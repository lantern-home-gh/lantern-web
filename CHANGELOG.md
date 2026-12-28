# Changelog

What each version of Lantern Home changed, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html), with each beta numbered `X.Y.Z-beta.N` before the release it leads to.

## [1.0.0-beta.10] - 2026-12-28

Lantern can be installed from GitHub. Lists get comments with links and pictures, recipes come in from Instagram, Facebook, and YouTube, a transaction can keep its receipt, and there's snow for the winter holidays. Phone apps from beta.9 keep working with this version. Rebuild the app with it to get the new screens.

### Upgrading

- **Lantern has a public address now.** Its files are at `github.com/lantern-home-gh/lantern-web` and its image is `ghcr.io/lantern-home-gh/lantern-web:latest`. If your `.env` names another address in `APP_IMAGE`, change it to that one. The install and upgrade guides use both.
- **The database changes in this version.** To go back to an earlier one, restore the backup Lantern makes before it upgrades, as the upgrade guide says.
- **One new setting, `APP_IMPORT_REPORTS_URL`,** which you can leave out. Set it empty to turn off questions about recipe imports (below).

### Added

- **Comments on list items and to-dos.** Choose **Add a comment** in an item's menu to talk it over or paste a link to the one you found. An item with comments shows how many it has. A link shows as a card. An admin can turn on **Show previews of links** in **Settings → Household**, and then the card has the page's picture and title. Some shops don't let Lantern read their pages, so their cards have no picture.
- **Recipes from Instagram, Facebook, and YouTube.** Paste a post's or a video's link, as you can with TikTok, and the recipe in its caption or description is saved with its cover photo.
- **A recipe's cover photo.** Upload one in the recipe's editor, or replace the one it has.
- **A receipt for a transaction that's already there.** Open a transaction you paid and choose **Add a receipt…**. With AI set up, Lantern reads it and lists what's different from the transaction, for you to use or skip.
- **Skip a chore.** In the app, an adult holds a chore's check and chooses **Skipped**. It earns no stars, and it isn't counted as missed.
- **Holiday mode,** in **Settings → Household**. **Winter holidays** brings snow to wall displays and to Home in the app, and a sleigh now and then.
- **Help improve recipe import.** When you fix a recipe that came from a link, Lantern may ask to send Lantern Home the link, the caption, what it read, and what you saved. It asks at most once a week and sends nothing unless you agree. An admin can have every fix sent without asking, in **Settings → Household**. That's off to start with.

### Changed

- **Editing a list item or a to-do** opens in a dialog, not in the middle of the list, and dialogs ease out as they close.
- **Home's to-dos card on a phone** is simpler. The due day is a button in words, and to-dos stand under their due headings.
- **A chore you check off** slides down to the done ones, rather than disappearing and coming back.
- **The budget's Month page** no longer has a quick add card at the top. Add to a category by opening it. **Add a transaction** and **Receipt…** are on the **Transactions** page.
- **Scroll bars** are thin and take the theme's colours.
- **After wrong passwords on your own server,** the wait is 10 seconds, not 15 minutes, in the phone app and when you change your password.

### Fixed

- **Photos in the phone app** load again after the app has been in the background overnight.
- **Home's order on a phone,** set in **Customise**, stays as you saved it.
- **An Immich photo whose files went missing,** such as after a restore without the photos folder, is downloaded again.

### Known limits in this beta

- **No notice of new versions** for an install from GitHub yet. Look at this changelog now and then.
- **The Raspberry Pi image and the mini PC's display package** aren't available to download yet. Their guides show how to make them.
- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), and two-way calendar sync (Google, Apple, and Proton calendars come in read only).
- **The budget** has one currency for the whole household, and statements come in as CSV files only.
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.
- **Home's arrangement for This device** is kept in that browser only: it isn't backed up, and clearing the site's data forgets it.
- **The editor colour themes** aren't checked for contrast.

## [1.0.0-beta.9] - 2026-12-01

A week of chores at a glance, a photo of yourself as your picture, plan ahead in Meals, refunds and repayments tied to what they pay back, a choice of budget charts, editor colour themes, and screens that show their shape while they load. Phone apps from beta.7 keep working with this version. Rebuild the app with it to get the new screens.

1.0.0-beta.8 was tagged but never published, because its release waited for an upload of debugging files that couldn't finish. Everything below was meant for it and comes with this version. A release no longer waits for that upload.

### Added

- **A week of chores.** Choose **Week** beside the date on **Chores** to see each person's chores for the whole week, with **Anyone** last. Today's tick off as usual, and the other days show what's due and what was done. On a phone, choose someone's tab to see their week. A wall display can open Chores on the week: set **Chores opens on** in its settings.
- **Your picture.** Anyone with a login can upload a photo of themselves in **More**, under **Your picture**. It shows instead of their buddy, emoji, or initial wherever their picture appears, on the wall display too. An admin can upload one for anyone in **Settings → Family**. It works on every plan and doesn't add anything to **Photos**. Lantern crops it to fit, so there's no crop step.
- **Plan ahead in Meals.** **Plan ahead** in the week's toolbar goes to the next week with nothing planned yet, looking up to eight weeks ahead. Its menu has **Open Meals on the week to plan**, which this device remembers, so Meals opens there.
- **Paid back.** In the budget, tie an income to the expense it pays back, such as a refund or a friend paying you back for dinner. Open a saved transaction you paid and choose **Pays back…** or **Paid back by…**, then pick the other one from any month. One income can pay back several expenses, such as one transfer for a dinner and the cinema, and several incomes can pay back one expense, such as three friends each paying their part. The Month and Year totals, the charts, and Home's **This month** card count only what's left after it's paid back. The transaction lists still show full amounts and say what each one is tied to, and **Untie** undoes one tie at a time, offline too.
- **Bar, Pie, or Sankey.** The budget's category chart on the Month and Year pages switches between bars, a pie, and a Sankey from income to spending. Each device remembers the choice for each page. In the Sankey, hover over or focus a category to see its five largest transactions.
- **Editor colour themes:** Solarized Dark, Midnight, Dracula, Nord, Gruvbox Dark, and Tokyo Night, under **Editor themes** in the theme picker. They keep their published colours, so some of their text is harder to read than in Lantern's other themes.
- **Screens show their shape while they load.** Home, the calendar, Chores, Lists, To-dos, Meals, the recipe box, Photos, and the pages under them show a skeleton in place of "Loading…". An image pulses until it loads, and shows an icon if it can't.
- **Usage and error reports, ready for later.** Lantern can now send usage counts and error reports to Lantern Home, without household data, with a setting to turn them off (`docs/guide/usage-reports.md`). This version sends nothing and doesn't show the setting, since the report addresses are empty unless an install sets them.

### Changed

- **The budget's Month page.** A category you open eases open and shut, and its transactions show as a striped table of day, merchant, memo, and amount. Quick add sits under the table and adds to that category. A row you hover over stands out from the rows beside it, and the transaction editor is wider on a computer.
- **Plainer words.** Lantern's messages and guides were rewritten in plainer English, and the guides have pictures of the demo household.
- **After restoring on another computer,** if the old `.env` didn't come along, notifications and links with other households pause rather than breaking. The top of the app says so. Putting the old `.env` back brings them back. If it's gone, an admin resets them there. Each browser keeps its choice of notifications, and linked households are asked to link again.
- **`migrate` stays up.** In `docker-compose.yml`, `migrate` now stays running and healthy once it succeeds, so Arcane and `docker compose ps` show Lantern as running rather than partly running. Download the new version's `docker-compose.yml` when you upgrade, as the upgrade guide says.
- **Moving home from hosting:** the hosted guide says what a backup brings to your own computer and what to set up again.

### Fixed

- **On a phone, with the keyboard up,** the screen runs to the keyboard's edge with no gap above it, and a press right after typing, such as **Add**, is no longer lost when the screen is scrolled to its end.
- **A wall display's turned screen** stays turned when the monitor is switched off and on or plugged in again (the `lantern-display` package).

### Removed

- **A display's pairing secret in the address.** A display now sends it only in a header (#923). A display left on its pairing screen since before 1.0.0-beta.1 shows a new code once it's reloaded.

### Security

- **Next.js 16.4.6**, with November's security fixes.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), and two-way calendar sync (Google, Apple, and Proton calendars come in read only).
- **The budget** has one currency for the whole household, and statements come in as CSV files only.
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.
- **Home's arrangement for This device** is kept in that browser only: it isn't backed up, and clearing the site's data forgets it.
- **The editor colour themes** aren't checked for contrast.

## [1.0.0-beta.7] - 2026-11-17

The budget's Month page is easier to read, and its transactions open to edit. Phone apps need rebuilding with this version.

### Added

- **Edit a transaction from the Month page.** Open a category's row and press one of its transactions: your own opens the editor, as on **Transactions**, and your share of someone else's opens **Refile** and **Send back**.

### Changed

- **The budget's Month page stands out.** A category you open shows its transactions in a card of their own under its row, with the payee and amount in bold and the quick add under its own heading. The quick add, **Insights**, and the **Income** and **Expenses** tables are cards, so the page's parts no longer run together. The quick add's **Merchant** label lines up with **Amount** and **Day**.

### Removed

- **What phone apps from beta.5 and beta.6 relied on:** a recipe's old one-number rating, and the budget's old **Payee rules** page. Those apps can't read recipes from a server on this version, so rebuild the app with this version first.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), and two-way calendar sync (Google, Apple, and Proton calendars come in read only).
- **The budget** has one currency for the whole household, and statements come in as CSV files only.
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.
- **Home's arrangement for This device** is kept in that browser only: it isn't backed up, and clearing the site's data forgets it.

## [1.0.0-beta.6] - 2026-11-16

Home laid out your way on a grid, merchants in the budget, everyone's own recipe ratings, receipts across categories, and pull to refresh on a phone.

### Added

- **Arrange Home on a grid.** On a computer, Home's **Customise** opens Home itself for arranging: drag a card anywhere, resize it from its corner, hide it, and set Home's size with the slider. Each card shows as much as fits its size. The household's Home (**Settings → Household**) and each wall display's Home (its settings) are arranged the same way, on a preview of the screen. On a phone, Customise keeps its list, and saving there keeps the computer's layout as it was.
- **Bigger Home cards show more.** The agenda shows as many days ahead as fit. A large **Grocery** card lists its items by category, to check off from Home. A large **To-dos** card lists every open to-do and adds one. **This month** says when you last entered something and charts this month's spending against the plan.
- **Merchants in the budget.** The shops and payees your household buys from are merchants, shared by every adult, so "COSTCO WHSE #0456" and "COSTCO BATH" are both Costco:
  - A merchant can file across categories, such as Costco at 80% Groceries and 20% Household. A bill from it becomes one transaction in both, each part with its own split.
  - Statement lines and receipts are matched to merchants. A payee that only looks like one asks **Costco?** first, and once you press **Yes** it's remembered for everyone.
  - **Budget → Import a statement → Merchants** adds, edits, merges, archives, and brings back merchants, and lists merchants that look the same. The payees you taught a merchant show only to you.
  - Payee rules became merchants, with their words, categories, and splits.
- **Quick add is a row.** Type the amount, press Tab, type a few letters of the merchant, and press Enter: the categories come from the merchant, and the day is today unless you change it. Typing `42.50 costco` into the amount still works. **More…** takes what you typed into the editor, which now edits a bill's categories and each one's split.
- **A receipt across categories.** A receipt whose items belong in several categories is read with a total for each, checked on the review screen, and added as one transaction across them.
- **Leave a category out of the charts.** On the budget's **Setup** page, **Leave out of charts** keeps a big category from swamping the planned-against-actual chart and the donut. **Rent or mortgage** starts left out. The totals and tables still count it.
- **Rate recipes as yourself.** Each person rates a recipe with their own stars. The recipe box shows the household's average, and a recipe shows each person's rating.
- **Pull to refresh on a phone.** Pull a screen down and let go to fetch the latest.
- **Report a bug.** **More → Report a bug** opens Lantern Home's feedback form, with your version filled in.

### Changed

- **Memo.** A transaction's note is now called its **Memo**. It shows on its own line under the payee, and on your own transactions you can tap it to change it in place.
- **Recipes' stars and favourites** change the moment you press them, before the server answers.
- **Appearance's themes** show three across on a phone, instead of one long column.
- **Hosted Lantern** can size its database connections (`APP_DB_POOL_SIZE`), so many households share one database server.

### Fixed

- **Home's arranging** no longer stops answering after a drag.
- **A list opened from a select** is readable in dark themes.
- **Full-screen views** (a photo, cook mode, a routine) keep clear of the phone's status bar, and Photos runs to the foot of the screen under the bottom bar.
- **A wall display's reload for a new version** fades the screensaver to black and brings it back, instead of flashing.
- **A to-do's star** moves to someone else only when whoever earned it gives it up.
- **Phone apps from an earlier beta** keep reading recipes, including after adding one, and the budget's old Payee rules page, from a server on this version.

### Security

- **Pages say where they may fetch from** (a Content-Security-Policy), so a page can't send anything to another site.
- **No wall display** makes calendar feeds, or takes the household's data in bulk (the export, backups, linked households), even with an admin's PIN.
- **A receipt being read** is its importer's alone, as their budget is.
- **On a hosted instance,** the services an admin connects, and the inbox's mail server, are checked against private addresses before Lantern connects.
- **Budget categories' names** never reach the charts' styles.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), and two-way calendar sync (Google, Apple, and Proton calendars come in read only).
- **The budget** has one currency for the whole household, and statements come in as CSV files only.
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.
- **Home's arrangement for This device** is kept in that browser only: it isn't backed up, and clearing the site's data forgets it.
- **Phone apps from an earlier beta** work with this version, but the next one stops answering their old recipe rating and Payee rules (#1845): update the app before then.

## [1.0.0-beta.5] - 2026-11-09

Home arranged for each device, themes you can see before you choose one, a quick add button that gets out of the way on a phone, and no more empty screen while the app opens.

### Added

- **Home for this device.** Home's **Customise** now asks where the cards are for: **All my devices**, as before, or **This device**, such as fewer cards on a phone. This device's choice is kept on that device and shows there in place of your other devices' arrangement. **Same as my other devices** goes back to it. Each person signed in on a shared computer keeps their own.
- **Download a backup.** In **Settings → Backups**, an admin can download any of the household's backups, to keep a copy elsewhere or to move Lantern to another server.

### Changed

- **Backups:** Lantern keeps the three newest backups instead of 14 days' worth (`APP_BACKUP_KEEP`). An install that sets `APP_BACKUP_RETENTION_DAYS` keeps its days.
- **Choosing a theme from the sidebar.** **Theme**, in the menu under your name, opens the themes as small previews in their own colours, as More → Appearance shows them, instead of a list of names. On a phone they slide up from the bottom. Tap one to try it; the previews stay open until you close them.
- **Home's meals card** has a **Recipe** button beside **Cook**, opening tonight's recipe.
- **The recipe box's tags** are one **Tags** menu beside Favourites and Not made lately, instead of rows of tag chips, so recipes start higher on a phone.
- **The budget's Setup page,** once Plan, is what every month starts from: each category's planned amount, your categories, repeating bills, and who can see your budget. On a phone the budget's tabs scroll sideways, so all of them are in reach, and a month with nothing planned points to Setup.
- **The budget on a phone.** Each category on the Month page is a block of its own, with its planned, actual, and remaining amounts side by side, instead of a wide table to swipe across. The Year page keeps its spreadsheet, with the category names pinned while the months scroll.
- **Budget categories have icons,** instead of emojis, beside their names. Choose a category's icon from a grid where you manage categories on the Plan page.
- **The quick add button on a phone** moves out of the way while you scroll down a screen and comes back as you scroll up. It also has a shadow, so it stands out from what's under it.

### Fixed

- **Opening the app** shows the Lantern mark, its flame flickering, until it's ready, instead of an empty screen, whether it starts fresh or comes back after a while away.
- **In Lantern's phone app,** the bottom bar steps aside under every sheet, so it no longer covers a sheet's buttons, as it did on the budget's **Add a transaction**.
- **The bottom bar on a phone** shows its shadow, its outline, and the light edge along its top, in the browser and the Android app.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), and two-way calendar sync (Google, Apple, and Proton calendars come in read only).
- **The budget** has one currency for the whole household. Statements come in as CSV files only, and a receipt is filed under one category (#1611).
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.
- **Home's arrangement for This device** is kept in that browser only: it isn't backed up, and clearing the site's data forgets it.

## [1.0.0-beta.4] - 2026-11-08

Lantern on a phone: a bottom bar, screens that slide in and out like an app's, and Chores one person at a time. Also leftovers in the meal plan, a pink theme, and a calmer screensaver on the wall display.

### Added

- **A bottom bar on phones.** On a phone, the app has a bar with Home, Calendar, Chores, Lists, and More, which opens every other screen. **More → Bottom bar** chooses the bar's four screens for that phone, and More stays last.
- **Screens slide on phones.** A deeper screen slides in from the right over the last, **Back** slides it away, and switching between the bar's screens crossfades.
- **Chores on a phone** shows one person's chores at a time, under a tab for each person and one for **Anyone**, and opens on yours.
- **Leftovers.** When you add a meal, **Leftovers on** puts "Leftovers: Lasagne" on any of the next three days, at the same mealtime. Leftovers aren't added to the grocery list again, and the recipe counts as made once.
- **Nora Borealis**, a pink colour theme, with pink buttons too. Choose it in More → Appearance, the sidebar's Theme menu, Settings → Household, or a display's settings.
- **A launch animation:** while the app starts, the Lantern mark's flame flickers.
- **The phone app's own bottom bar.** In Lantern's phone app (not in the app stores yet), the bar is the phone's own, and it slides away while you scroll down a screen.

### Changed

- **One add button on a phone's lists.** A list's own **Add item** field is the way to add, and the keyboard's **Done** adds the item and stays up for the next. Done with nothing typed puts the keyboard away.
- **Home's quick add button** shows on phones again, now that the bar has no add button of its own.
- **The screensaver changes gently.** Its clock, date, weather, captions, and cards crossfade to what's next, and the screensaver and night mode fade in and out when they start or end by themselves. A tap still ends either at once.

### Fixed

- **The recipe page** fits a phone's width.
- **The meal editor's Day and Mealtime lists** read in order on an iPhone. They read Sunday first when the list opened above the field.
- **The screensaver's date** stays put when a card's line is long; the line is cut short instead.
- **The end of a screen** scrolls clear of the bottom bar, in the browser and the phone app.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), and two-way calendar sync (Google, Apple, and Proton calendars come in read only).
- **The budget** has one currency for the whole household. Statements come in as CSV files only, and a receipt is filed under one category (#1611).
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.

## [1.0.0-beta.3] - 2026-11-06

The budget: each adult's own monthly budget, kept in Lantern alongside the family's calendar and lists, with bank statements and receipts brought in rather than typed. Also fixes for iPhones and iPads, and the wall display in the online demo.

### Added

- **A budget for each adult.** It's off until an admin turns on **Budget** in Settings → Household, which also fixes the household's currency. Each adult plans their month by category and records what they spend and earn. Quick add reads `42.50 groceries Tesco`, amount fields take sums such as `12.93+100/12`, and transactions added offline wait on the device. A budget is private unless its adult shares it with other adults, and the Household view adds up yours and those shared with you. Children, contributors, and wall displays never see it.
- **Splitting costs between adults.** Split a transaction equally, by amounts, or by percentage. Each share lands in the other adult's budget at once, where they can file it under another category or send it back. **Balances** shows who owes whom, with the splits behind it, and **Settle up** records a repayment.
- **The budget's pages.** **Month** shows the month at a glance against the plan, the categories over budget, and planned against actual as a chart. **Plan** holds each category's every-month amount, who can see your budget, monthly repeats such as bills, and the household's categories. **Year** shows the year to date, income against expenses by month, and where the money went. **Transactions** lists, searches, and filters a month's transactions. Home can show a **This month** card (Customise → Show This month).
- **Bank statement imports.** Under Transactions, **Import a statement** brings in a CSV file exported from your bank's website, into an account that remembers how its files are laid out. Lantern guesses the columns, ticks the money out that isn't in your budget yet, and marks lines imported before or that look like a transaction you typed. Importing the same file again adds nothing, and **Undo import** takes an import back whole. Lantern never connects to your bank.
- **Payee rules.** Under Import → **Payee rules**, a rule files a statement's lines under a category, with a split if you like, such as everything from `TESCO` under Groceries. Moving an imported transaction to another category offers to make a rule for it.
- **Receipts read by AI.** While an admin has set up AI, **Receipt…** on the budget's Month page sends a receipt's PDF, or its photo with a model that reads images, to your household's AI provider. You check the payee, day, amount, and category, and choose a split, before it's added, and the transaction keeps the receipt (**Show the receipt** in its editor).
- **The wall display in the online demo.** The demo at demo.lanternhome.org now has the wall display too, behind **Wall display** in its top strip.

### Fixed

- **iPhones and iPads:** dragging past the end of a list no longer freezes the screen until you lift your finger, text fields no longer draw a focus outline when tapped, and the app's top bar keeps clear of the Dynamic Island.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), and two-way calendar sync (Google, Apple, and Proton calendars come in read only).
- **The budget** has one currency for the whole household. Statements come in as CSV files only, and a receipt is filed under one category (#1611).
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.

## [1.0.0-beta.2] - 2026-11-05

A small beta after 1.0.0-beta.1: the calendar now fits the screen as that beta meant it to, and the app says which version it's running.

### Added

- **The running version in the sidebar.** The foot of the app's sidebar names the version and the commit it was built from, such as "Lantern 1.0.0-beta.2 · 1a2b3c4", so you can tell at a glance what you're running.

### Fixed

- **The calendar fits the screen.** On a tablet or computer, the week and day views now fit the window without scrolling, as 1.0.0-beta.1 meant them to. They show the household's Calendar hours from Settings → Household, widened to take in an event outside them and the current time. On a phone they still scroll through the whole day.
- **The release's mobile bundle.** The release workflow attaches the mobile app's bundle again; 1.0.0-beta.1's was attached by hand.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), two-way calendar sync (Google, Apple, and Proton calendars come in read only), and the wall display in the online demo (#1298).
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.

## [1.0.0-beta.1] - 2026-11-05

The first release of Lantern Home: the family's calendar, chores, lists, meals, and photos, on a computer, everyone's phones, and a screen on the wall, running on your own server. It's a beta: everything below is in daily use, and the betas that follow lead to 1.0.0.

### Home

- Home is the screen Lantern opens on: what's left of today and the week ahead with the weather, tonight's dinner, the grocery list, to-dos, countdowns, everyone's chores, and a photo slideshow.
- Each person arranges their own Home in the app, and the wall displays show the household's or their own.
- Quick add on Home adds an event, a meal, a list item, a to-do, or a chore.

### Calendar

- Day, week, month, schedule, and multi-week views, with each person in their own colour and a filter by person.
- Repeating events, changed as this event, this and following, or all events.
- Google, Apple, Proton, and any other calendar link come in read only, and Lantern's own calendar goes out as a link any calendar app can subscribe to.
- Birthdays, holidays for a country or region, countdowns, the weather at an event's time, and, if you like, meals and to-dos on the calendar.
- Member rules put events under the right person by a word in their title, and invitations sent to the household's own mailbox become events that follow the organizer's changes.

### Chores and rewards

- Chores that take turns, come round several times a day, and roll over or expire when missed, with an adult's OK if you want one.
- Routines a child can follow one big step at a time, with a big emoji or picture for each step and a celebration at the end.
- Stars for chores, routines, habits, and to-dos, spent on rewards an adult approves, with savings goals, habit streaks, a weekly recap, and each person's history.
- Settings → Household turns points and rewards off for families who don't want them.

### Lists and to-dos

- A grocery list sorted by category, which remembers what you buy as products, and follows a store's own aisle order when you pick the store.
- Quick add reads "2 l milk" as an amount and an item, and "salt and pepper" as two things to buy; Lantern finds products that are one thing under two names.
- Lists keep working without a signal, and can be shared or downloaded as text.
- To-dos with a due day and time, for one person or several, shown on the calendar too; hold a to-do's check to say who did it.

### Meals and recipes

- A week's meal plan by slot (breakfast, lunch, dinner, snack, or your own), with Repeat last week and saved template weeks.
- A recipe box filled from a recipe page's link or a TikTok caption, photo included, or brought over from Mealie or Tandoor.
- Add a recipe, a day, or a whole week to the grocery list, merged with what's already there.
- Cook mode shows one step at a time beside the ingredients and keeps the screen on, and "Not had lately" suggests favourites you haven't had in a while.

### Photos

- Photos come from the albums you choose on your Immich server, kept in step, with Recently added first and short videos if you turn them on.
- They play on Home and as the wall display's screensaver, with the time, the weather, and a few of the day's cards.
- Relatives without a login send photos through a private upload link, and an adult approves each one; a contributor login shows a relative the photos and nothing else.
- Photos from the library become people's avatars and pictures for routine steps, and an adult can hide a photo for good.

### Wall displays

- Pair any screen from the app with a code: a tablet, a mini PC, or a Raspberry Pi, in landscape or portrait, with big touch targets.
- An adult's PIN for changes, night mode on a schedule, an on-screen keyboard, the Today panel, and a mode for screens nobody touches.
- A display keeps showing today, the chores, the lists, and the week's meals when the network drops, catches up after, and reloads itself after an update.
- A Debian package turns a mini PC into a display, and a Raspberry Pi image does the same for a Pi.

### Phones and the app

- A desktop app with a sidebar that works on phones too, and installs to the Home Screen.
- Changes reach every screen within a second or two.
- Notifications for event reminders, chore reminders, and reward requests, each turned on per device.
- Light and dark, colour and seasonal themes, a household accent colour, and twelve buddy drawings to use as an avatar.

### Integrations

All of these are off until an admin turns them on, and Settings → Integrations shows each one's last sync and any error.

- AI, with Anthropic's API or a model you run yourself, such as Ollama: it reads pasted text, emails, PDFs, and photos into events, list items, and meals for you to check before anything is added, and suggests meal ideas.
- List sync mirrors a Lantern list into Home Assistant, Grocy, or Mealie.
- Linked households share chosen calendars and albums with another Lantern household.
- The update check tells admins when a new version is out: a beta install about the next beta, and a stable one only about releases.

### Household and accounts

- A setup wizard for the household, its first admin, and the family, protected by a setup token.
- Admins, adults, children, and contributors, each seeing what their role allows; logins for those who want one, and PINs for the wall.
- Change your own password in More; common passwords are refused, and a forgotten one is reset from the server's command line.
- New people get a welcome and a Getting started card with a few first steps.

### Operations

- Runs with Docker Compose on amd64 or arm64, with PostgreSQL beside it, in about half a gigabyte of memory.
- Numbered releases: each version's image is tagged with its number, and betas also come out on the `:next` tag for households that want them early.
- Nightly backups kept for 14 days, a backup before each upgrade changes the database, Export everything, and a guide to restoring.
- Settings → Storage shows the disk, and warns admins past a threshold.
- No telemetry: Lantern calls only the services an admin turns on.

### Since the last update

What changed for households already running Lantern from `main`, since its last update there.

#### Added

- **A welcome for new people.** Anyone opening Lantern for the first time gets a short welcome in words for their role, then a Getting started card on Home with a few first steps, ticked off as they're done; on a computer, one of them shows a code to open Lantern on a phone. More → Getting started brings it back. People who already had a login aren't shown it.
- **Numbered releases.** Lantern now comes out as numbered versions, starting with this beta. Betas are also published on the `:next` image tag for households that want them early, and the update check follows the track the image came from.
- **What's new.** After each update, a short note says what changed, once on each device; More → What's new lists every version's.
- **A demo that runs in the browser.** Lantern's online demo is the real Lantern running in the visitor's browser, with a family to explore and things to try.
- **Pausing chores and routines.** A stored chore or routine has an Active switch, so it can rest for a while without being deleted.

#### Changed

- **The calendar fits the screen** on tablets and computers: the week and day show the household's hours without scrolling, and the month shows as many events a day as fit, with "+N more".
- **A future day's chores wait for their day.** On a later day, the Chores screen says they can be checked off on the day, not before.
- **Comma lists split.** "salt, pepper, and paprika" on a grocery list or in a recipe becomes three products, as "salt and pepper" already became two.
- **Invitations and linked households' events** no longer offer Edit and Delete, which never worked: their detail offers Hide and "Who's it for?", and hidden ones can be shown again from Settings → Calendars.
- **Deleting an event on a wall display asks for an adult's PIN**, and the display's setting now reads "Add and edit events". Giving or removing a login needs an admin signed in, not a PIN on a display, and a child can only mark a to-do as done by themselves.
- **The setup wizard** refuses a birthday in the future and stops at 20 family members; add more in Settings → Family.
- **Overdue chores show their day** ("Overdue · Thu"), finishing one says which day it was for with Undo, and an empty column says "Nothing today". Saving a chore warns first when it would start the turns again from today.
- **Back goes back.** Chores' History, Points, This week, and Rewards pages, and the Meals screen's Manage templates and Meal slots, return to the day or week you came from.
- **Meals:** each day is named with its date, cook mode's steps move with the arrow keys, and Save week as template waits for a week with meals.
- **Each tab is titled** with its section's name, and an address Lantern doesn't know says so instead of showing Home.
- **Quicker updates.** A change refreshes what's on screen once, instead of two or three times.

#### Fixed

- **Calendar:** a moved occurrence no longer shows twice or deletes its whole series, long-running series keep showing, and editing one occurrence again works, switching it to or from all day included. A weekly event no longer skips its first day, and every repeat change is applied. The week and day views no longer jump back to their first hour every minute, and a sole holiday calendar can be deleted.
- **Saving at the same time:** saving a chore, reward, routine, habit, recipe, or list item no longer undoes a change someone else made to it meanwhile, and retrying a failed save no longer makes a second one.
- **Times:** clocks turn over on the minute, every time follows the household's time zone and its 12- or 24-hour setting, and dates in early years are kept as written.
- **Invitations:** an update to one occurrence no longer overwrites the series, cancelling a single occurrence removes it, and the organizer's updates still arrive after you assign people or hide the event. The mailbox stays connected on quiet servers.
- **Chores and rewards:** approvals no longer get stuck on paused chores, turns stay right around a rotation's restart and after someone is deactivated, and habit and routine stars aren't paid twice after an edit. An editor's error clears as soon as it's fixed, the Points page names habits, routines, and rewards, and a failed approval or request says so.
- **Lists and recipes:** a to-do's editor stays open while you pick its date; ingredient lines read "c." for cups, "3 x milk", "a knob of butter", hyphenated sizes, mixed numbers, dozens, and sized cans, and a halved "2 lemons" shows as "1 lemon"; plurals such as "berries" match their singular; an adult's decision on duplicate or two-in-one products is kept; and list downloads follow the 24-hour clock. A store can't be given a blank or taken name, a long item name says how long it may be, and the family member who only sees photos is no longer offered as a person on lists and to-dos.
- **Meals:** changing who a meal is for works after someone is deactivated, quick add opens on the right day, a stalled recipe site no longer blocks recipe import until a restart, an interrupted Mealie or Tandoor import ends instead of staying under way, and a deleted recipe's page says so with a way back.
- **Keyboard and screen readers:** the focus stays in place after checking, editing, or deleting in Lists, To-dos, Meals, Chores, Photos, and the calendar, and on buttons that are busy saving; the suggestions under a list's quick-add field work with the arrow keys; and names, headings, and contrast found wanting are fixed.
- **Home:** Home shows its cards offline, a check's stars no longer pile up, and a removed album no longer leaves Photos stuck.
- **Photos:** the Immich sync no longer stalls on a bad photo date, an unchosen album's photos leave, returning photos come back at once, the viewer keeps its photo when the library refreshes, and a failed upload approval goes back to the queue.
- **Wall displays:** the keyboard and dialogs stay under night mode and the screensaver, a display finds its way back after a database restart, and a wrong or expired pairing code says so. Offline, a display or phone no longer shows yesterday's chores as today's, and waiting changes survive more than a week offline.
- **Settings and accounts:** typing in Settings → Household's Locale no longer crashes the page; deactivated members show under Deactivated and can be reactivated; a changed birthday, name, or colour shows at once everywhere; after a password change, the login's other devices stop getting notifications; and saving settings from an older tab no longer resets newer ones.
- **AI:** pasted text and forwarded emails now reach the model (it was sent nothing), a slow local model no longer ends in an error after saving, applying an import can be retried after a failure, and reading a recipe from a Chinese, Japanese, or Korean caption with AI works.
- **List sync and linked households:** list sync recovers from a deleted list and takes a Home Assistant address ending in `/api`; a deleted or unchosen calendar or album stops being shared, and a photo in two shared albums is copied once.
- **Security:** five wrong PINs lock a display however fast they come; displays no longer see chores kept off displays; Lantern no longer keeps PIN or password hashes or show-once links in its record of recent requests; requests have a size limit; a crafted event in a subscribed calendar can't stall the server; mail with a forged sender is ignored; and the database password no longer shows in the server's process list while an upgrade backs up and migrates the database.
- **Upgrades:** a failed backup before an upgrade no longer leaves a large unfinished file behind, and the health check works when `APP_PORT` is set but empty.

### Known limits in this beta

- **Not here yet:** a phone app from the app stores (for now, add Lantern to the Home Screen from the browser), two-way calendar sync (Google, Apple, and Proton calendars come in read only), and the wall display in the online demo (#1298).
- **Email invitations** need a mailbox with IMAP and an app password: Gmail, iCloud Mail, and Fastmail work, and Outlook.com and Proton Mail don't.
- **Keyboard use:** a few places can still lose the focus: moving or deleting a list item from its menu, moving a meal slot, and the wall display's PIN pad.
- **A change being saved as the page reloads** can be lost without a notice (#1513). After reloading in the middle of saving, check the change is there.
