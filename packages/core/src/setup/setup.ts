// setup.ts: first-run setup: one call creates the household, the first admin with their login and PIN, and the other
// members, or nothing at all. Setup runs once; afterwards it answers 409 for good.

import {
  nowInstant,
  type Household,
  type Member,
  type SetupCheck,
  type SetupRequest,
  type SetupStatus,
} from "@app/shared";
import { recordAudit } from "../audit";
import { BIRTHDAYS_CALENDAR_NAME } from "../calendar/birthdays";
import { MEALS_CALENDAR_NAME } from "../calendar/meals";
import { TODOS_CALENDAR_NAME } from "../calendar/todos";
import { DEFAULT_MEAL_SLOTS } from "../meals/slots";
import { createAccount, type AccountUser } from "../auth/account";
import type { Auth } from "../auth/auth";
import { assertPasswordAllowed } from "../auth/password-policy";
import type { Db, Tx } from "../db";
import { fromInstant, fromPlainDate } from "../db/dates";
import { ConflictError, ForbiddenError } from "../errors";
import { Prisma } from "../generated/prisma/client";
import { householdExists, toHousehold } from "../household/household";
import { memberInclude, toMember } from "../members/members";
import { hashPin } from "../members/pin";
import { setupTokenSource, verifySetupToken, type SetupEnv } from "./token";

/** The name of the calendar every household starts with. */
export const FAMILY_CALENDAR_NAME = "Family";

/** The default Grocery list every household starts with (LST-1); the backfill migration writes the same row. */
export const DEFAULT_GROCERY_LIST = {
  name: "Grocery",
  color: "lime",
  icon: "🛒",
  type: "grocery",
  isDefaultGrocery: true,
  sortOrder: 0,
} as const;

/**
 * The default To-dos list every household starts with (LST-1, LST-8), in the To-dos section; the backfill migration
 * writes the same list, after the household's own lists in the order. Unlike Grocery it is an ordinary list, which can
 * be renamed or deleted.
 */
export const DEFAULT_TODO_LIST = {
  name: "To-dos",
  color: "sky",
  icon: "✅",
  type: "todo",
  sortOrder: 1,
} as const;

/** What setup created. */
export interface SetupResult {
  readonly household: Household;
  readonly member: Member;
  readonly user: AccountUser;
}

/**
 * Whether setup has run, and where the token is for a wizard that still has to.
 *
 * @param db - The database client.
 * @param env - The settings.
 * @returns The status.
 */
export async function getSetupStatus(db: Db, env: SetupEnv): Promise<SetupStatus> {
  return { complete: await householdExists(db), tokenSource: setupTokenSource(env) };
}

/**
 * Checks, for the wizard, what only the server can: the token, and then the admin's password against the common ones,
 * so each is reported on the step where it was typed rather than after Create household. Writes nothing. It tells
 * nobody more than POST /setup and the place search's token check already do.
 *
 * @param db - The database client.
 * @param env - The settings, for the token.
 * @param input - The token, and the password once the wizard has it.
 * @throws ConflictError (`setup_complete`) when a household exists.
 * @throws ForbiddenError (`setup_token_invalid`) for a wrong token.
 * @throws ValidationFailedError (`common_password`) for a password on the list.
 */
export async function checkSetup(db: Db, env: SetupEnv, input: SetupCheck): Promise<void> {
  if (await householdExists(db)) throw alreadyComplete();
  // The token first, as in completeSetup: only someone who holds it learns anything about the password.
  if (!(await verifySetupToken(db, env, input.token))) {
    throw new ForbiddenError("The setup token is wrong.", "setup_token_invalid");
  }
  if (input.password !== undefined) assertPasswordAllowed(input.password);
}

/**
 * Runs first-run setup.
 *
 * The admin's login is created first, through Better Auth, which writes through its own adapter and so can't join the
 * household transaction. The household, members, PIN, and audit row are then written in one transaction; if that
 * fails for any reason, the login is deleted again, so a failed setup leaves no account behind. Two setups racing each
 * other both get past the first check; the `household.singleton` unique index lets one commit, and the other cleans
 * up its login and answers 409 like any late setup.
 *
 * @param db - The database client.
 * @param auth - The Better Auth instance, for the login.
 * @param env - The settings, for the token.
 * @param input - The validated request.
 * @returns The household, the admin's member, and their user.
 * @throws ConflictError (`setup_complete`) when a household exists, or when the admin's email is taken.
 * @throws ForbiddenError (`setup_token_invalid`) for a wrong token.
 * @throws ValidationFailedError from account creation (name, password).
 * Side effects: writes `user`, `account`, `household`, `member`, `member_pin`, `calendar`, `list` (the default Grocery
 * and To-dos lists), `meal_slot` (the four default slots), and `audit_log`; deletes the `setup_token` row.
 */
export async function completeSetup(
  db: Db,
  auth: Auth,
  env: SetupEnv,
  input: SetupRequest,
): Promise<SetupResult> {
  if (await householdExists(db)) throw alreadyComplete();
  // Checked before anything is written, and in constant time (token.ts). The order matters: an attacker must not
  // learn from the response whether the token or the email was the problem, so the token comes first.
  if (!(await verifySetupToken(db, env, input.token))) {
    throw new ForbiddenError("The setup token is wrong.", "setup_token_invalid");
  }

  const pinHash = await hashPin(input.admin.pin);
  const user = await createAccount(
    { email: input.admin.email, name: input.admin.name, password: input.admin.password },
    auth,
  );

  try {
    return await db.$transaction((tx) => createHousehold(tx, input, user, pinHash));
  } catch (error) {
    // Better Auth cascades the account and any session with the user.
    await db.user.delete({ where: { id: user.id } }).catch(() => undefined);
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw alreadyComplete();
    }
    throw error;
  }
}

/**
 * The household transaction: everything setup writes except the login.
 *
 * @param tx - The transaction.
 * @param input - The validated request.
 * @param user - The admin's login, created already.
 * @param pinHash - The admin's hashed PIN.
 * @returns What was created.
 */
async function createHousehold(
  tx: Tx,
  input: SetupRequest,
  user: AccountUser,
  pinHash: string,
): Promise<SetupResult> {
  const { household: h, admin } = input;
  const household = await tx.household.create({
    data: {
      name: h.name,
      timezone: h.timezone,
      locale: h.locale,
      timeFormat: h.timeFormat,
      weekStart: h.weekStart,
      units: h.units,
      locationLabel: h.location?.label ?? null,
      lat: h.location?.lat ?? null,
      lon: h.location?.lon ?? null,
      // The setup step's answer (TEL-1): left out where the step wasn't shown, which leaves the household unanswered.
      ...(input.reports === undefined
        ? {}
        : { reportsOn: input.reports, reportsAnsweredAt: fromInstant(nowInstant()) }),
    },
  });
  const member = await tx.member.create({
    data: {
      name: admin.name,
      color: admin.color,
      avatarEmoji: admin.avatarEmoji ?? null,
      role: "admin",
      birthday: admin.birthday === undefined ? null : fromPlainDate(admin.birthday),
      userId: user.id,
      sortOrder: 0,
      pin: { create: { pinHash } },
    },
    include: memberInclude,
  });
  // One at a time rather than createMany: the order of the list is the order on the display, and createMany gives no
  // ordering guarantee for the generated ids.
  for (const [index, other] of input.members.entries()) {
    await tx.member.create({
      data: {
        name: other.name,
        color: other.color,
        avatarEmoji: other.avatarEmoji ?? null,
        role: other.role,
        birthday: other.birthday === undefined ? null : fromPlainDate(other.birthday),
        sortOrder: index + 1,
      },
    });
  }
  // The household's first calendar (CAL-5): the default for new events, since it is the first visible local one. Its
  // colour shows on events that belong to nobody in particular; members' events take the member's colour.
  await tx.calendar.create({ data: { name: FAMILY_CALENDAR_NAME, color: "slate", sortOrder: 0 } });
  // The virtual birthdays calendar (MEM-3), so Settings → Calendars can hide it.
  await tx.calendar.create({
    data: { kind: "birthdays", name: BIRTHDAYS_CALENDAR_NAME, color: "coral", sortOrder: 0 },
  });
  // The virtual Meals calendar (MEAL-5), hidden until the household turns it on in Settings → Calendars.
  await tx.calendar.create({
    data: {
      kind: "meals",
      name: MEALS_CALENDAR_NAME,
      color: "tangerine",
      visible: false,
      sortOrder: 0,
    },
  });
  // The virtual To-dos calendar (LST-8), shown from the start: dated to-dos belong on the calendar.
  await tx.calendar.create({
    data: { kind: "todos", name: TODOS_CALENDAR_NAME, color: "sky", sortOrder: 0 },
  });
  // The default Grocery and To-dos lists (LST-1), named in English like the Family calendar; the household renames them.
  await tx.list.create({ data: DEFAULT_GROCERY_LIST });
  await tx.list.create({ data: DEFAULT_TODO_LIST });
  // The planner's four slots (MEAL-1), named by kind so they read in the household's language.
  await tx.mealSlot.createMany({ data: DEFAULT_MEAL_SLOTS.map((slot) => ({ ...slot })) });
  // The generated token has done its job; `lantern-admin setup-token` then has nothing to print (SET-4).
  await tx.setupToken.deleteMany();
  await recordAudit(tx, {
    principal: { kind: "user", userId: user.id, memberId: member.id, role: "admin" },
    action: "household.setup",
    entity: "household",
    entityId: household.id,
    diff: {
      name: household.name,
      timezone: household.timezone,
      locale: household.locale,
      members: input.members.length + 1,
    },
  });
  return { household: toHousehold(household), member: toMember(member), user };
}

/**
 * The error for setup after setup.
 *
 * @returns A 409 the wizard can recognize.
 */
function alreadyComplete(): ConflictError {
  return new ConflictError("Setup is already complete.", "setup_complete");
}
