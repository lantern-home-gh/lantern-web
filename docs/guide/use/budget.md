---
title: "The budget"
description: "Each adult's own monthly budget: plan by category, add what you spend, split costs with another adult, mark what's paid back, and settle up."
sidebar:
  order: 15
---

The budget helps each adult in the household keep a monthly budget of their own. You plan what you expect to earn and spend in each category, add what you actually spend, and Lantern shows how the month is going. Costs you share with another adult, such as rent or groceries, can be split, and Lantern keeps track of who owes whom. When someone pays you back for something, such as a friend's share of a dinner, you can mark it as paid back so it doesn't count as spending.

**What you need first:** an admin turns the budget on (below). It's for adults and admins only. Children, contributors, and wall displays never see it.

## Turn the budget on

An admin does this once for the household.

1. Open **More**, then **Settings**, then **Household**.
2. Turn on **Budget**. A **Currency** field appears, already set to the currency your household's region uses.
3. Change the currency if it's wrong, then press **Save**. You'll see **Saved.**

**Budget** now appears in the sidebar for every adult and admin, with a starter set of categories (rent, groceries, salary, and so on) that everyone shares.

Pick the currency carefully. Amounts are kept in that currency, and changing it later relabels them but doesn't convert them.

## Who can see your budget

Your budget is yours. Nobody else can open it, not even an admin, unless you share it.

1. Open **Budget**, then **Setup**, what every month starts from.
2. Under **Who can see my budget**, press the name of each adult you want to share it with.

They can read your budget but can't change anything. To stop sharing, press their name again.

**What the budget doesn't hide:** whoever runs the Lantern server can read every budget in the household's export and backups, as with everything else in Lantern. If that matters to you, keep it in mind.

## Plan your month

1. Open **Budget**, then **Setup**.
2. Type what you expect each month in a category's field, such as `1200` for rent, then leave the field. It saves by itself.

You can type a sum, such as `1200/12` for a yearly bill spread over the months, and Lantern works it out. The Setup page shows your planned income and spending, what's left over, and your savings rate.

To plan one month differently (a birthday month, say), change that category's planned amount on the **Month** page instead. That changes only the month you're looking at.

Under the categories, you can add your own, rename them, or archive ones you don't use. Categories are shared by every adult, so a split cost can land in either person's budget.

### Keep a big category from swamping the charts

Rent or a mortgage is usually many times any other cost, so on the charts every other category would be a sliver. A spending category can be left out of the charts that compare categories:

1. On the **Setup** page, under **Categories**, find the category, such as **Rent or mortgage**.
2. Turn on **Leave out of charts** beside it.

   The **Planned and actual** chart on the **Month** page and **Where the money went** on the **Year** page leave it out, and say so under the chart.

**Rent or mortgage** starts left out. Leaving a category out changes only those charts: the tables, the totals, what's left over, and the income and expenses charts still count it. The setting is the same for every adult.

## Add what you spend

On the **Month** page, press a category's name, such as **Groceries**. Its transactions open under it, with a row for adding one to that category:

1. Type the **Amount**, such as `42.50`. Sums work too, such as `12.93+100/12`.
2. Press **Tab** and type a few letters of the shop in **Merchant**. Lantern lists the merchant those letters suggest first, then merchants you used recently. Press **Enter** to take the first one and add the transaction. Use the arrow keys to choose another.
3. The transaction stays in that category, whichever categories the merchant usually has. Press **Split by category** to share it with another category, and change the amounts. The last one you haven't changed takes the difference.
4. **Day** is today unless you change it.

You can also type `42.50 costco` straight into **Amount**. The words move into **Merchant** for you.

**More about the row:**

- **A new merchant:** with text that isn't a merchant, press **New merchant “…”** to add one, while you're online.
- **Sharing:** if you split a merchant with someone (see [Look after the merchants](#look-after-the-merchants)), each category is split that way. The row says so under the categories.

For more detail, open the **Transactions** page and press **Add a transaction**. You'll see:

- **Amount**: a refund is a negative amount.
- **Day**, **Merchant**, **Payee**, the **Category** or the categories, and **Memo**. A merchant fills in its categories. Costco at 80% Groceries and 20% Household turns a 200 bill into 160 and 40.
- **Split with**, for spending: press another adult's name to share the cost (below). On a bill in several categories, each category has its own **Split with**.
- **Repeat monthly**: adds the same transaction every month on the same day, starting next month. It's good for rent, subscriptions, and salary.

Press **Save**. Transactions you add while offline wait on your device and are sent once you're back online.

### Add a memo

A transaction's memo shows on its own line under its payee, on the **Transactions** page and in a category's transactions on the **Month** page. To add or change one on a transaction you paid:

1. Press **Add a memo** under it, or the memo itself to change it. A field opens in its place.
2. Type the memo and press Enter, or click away. Press Escape to leave it as it was, and clear the field to remove the memo.

A memo on someone else's transaction, such as one they split with you, shows but can't be changed. Imported transactions start with the bank's text as their memo.

## Import a bank statement

Instead of typing everything in, you can bring in a CSV file exported from your bank's website. Most banks offer one under statements or transactions, sometimes called **Download** or **Export**. Lantern doesn't connect to your bank.

1. Open **Budget**, then **Transactions**, and press **Import a statement**.
2. Under **Account**, choose the account the file is from, or choose **New account** and type a name, such as `Current account`.
3. Under **Statement file (CSV)**, choose the file. Lantern reads it on your device, and you'll see the transactions it found under **In the file**.
4. Under **Columns**, check what each column holds: the date, the payee, and the amount. Lantern guesses them from the file's column names. If the dates or amounts look wrong, change **Dates look like** or **Numbers look like**. The account remembers your choices for its next file.
5. Under **Lines to import**, tick the lines you want. Money you spent starts ticked, and money in starts unticked. A line marked **Imported before** is already in your budget, and one marked **May already be in your budget** looks like a transaction you typed.
6. Choose a category for each ticked line, or use **File the ticked lines without a category under** to file them all at once. Then press **Import**.

Importing the same file again adds nothing new, so it's safe to import a statement that overlaps the last one. If something went wrong, find the import under **Past imports** and press **Undo import**. Everything it added is removed, and you can import the file again.

### File lines with merchants

Merchants are the shops and payees your household buys from, such as Tesco or the electricity company. The list is shared by every adult, but what each of you spends stays your own. A merchant files the lines you import for you. A line whose payee matches its words is filed under its category, with your own split for it if you set one.

1. On **Import a statement**, press **Merchants**, then **Add a merchant**.
2. Give it a **Name**, such as `Tesco`.
3. Under **Words**, type words from the payee as your bank writes it, such as `TESCO`. They're found anywhere in the payee or memo, ignoring capitals.
4. Choose the category. If you share its costs, choose **Your split** and who you split it with. Only you see your split.
5. Press **Add merchant**.

When a line matches more than one merchant, the one with the longest words wins, so `TESCO EXPRESS` beats `TESCO`.

A merchant in several categories, such as Costco at 80% Groceries and 20% Household, files the line in both. The preview says **Filed by Costco: 80% Groceries · 20% Household**, and the line becomes one transaction in two categories. Choosing a category for the line files it all there instead.

To file a line with a different merchant, press the merchant's name beside the line (or **Merchant…** when it has none), type a few letters, and choose one. Lantern remembers that payee for the merchant, as **Yes** does below.

Lantern also recognizes a merchant from the start of the payee, ignoring store numbers and towns' codes. A line from `COSTCO WHSE #123` shows **Costco?** beside it. Press **Yes** to file it with Costco. Lantern remembers that payee, so the next line from it is filed by itself, for everyone in the household. You see the payees you taught on the Merchants page; other adults don't. When you change an imported transaction's category, Lantern offers to make its payee a merchant under that category, with **Add merchant** in its message.

If you had payee rules before, they became merchants. Each rule's words, category, and split carried over, and rules with the same words from different adults became one merchant.

### Look after the merchants

On the **Merchants** page:

- **A merchant across several categories:** press **Edit**, then under **Categories** press **Add a category** and give each category its share, such as 80% Groceries and 20% Shopping. The shares add up to 100%. A new bill from that merchant starts split that way.
- **Two merchants that are one:** press **Merge into…** on the one to go, choose the one to keep, and press **Merge**. Its words and every transaction filed with it move to the one you keep. Under **Possibly the same**, Lantern also lists merchants whose names look alike. Press **Merge into …**, or **Not the same** so it stops asking.
- **Payees you taught:** under each merchant, **You taught** lists the payees you confirmed for it. Press one to forget it. Other adults don't see yours, and you don't see theirs.
- **A merchant you archived:** it's listed under **Archived**. Press **Bring back** to use it again.

When you change a transaction's categories and it has a merchant, Lantern offers to file that merchant that way from now on, with **Update** in its message: one category, or for a bill in several categories, their shares.

## Add a receipt

While an admin has set up AI (see [AI](../setup/ai.md)), the AI can read a receipt for you. The receipt goes to the AI provider your household chose, and nothing is added until you check it.

1. Open **Budget**, go to the **Transactions** page, and press **Receipt…**.
2. Choose a PDF of the receipt, or a photo of it if your household's AI model reads images. You'll see the import while the AI reads it, which takes a few seconds.
3. Check the card under **Spending**: the payee, the day, the amount, and the category. If the payee matches a merchant, the card names it, and the merchant's categories start the receipt's. Choose a category if it's empty, and split the cost with another adult if you shared it.
4. Press **Add**. The receipt becomes a transaction in your budget.

To see the receipt later, open the transaction and press **Show the receipt**.

### A receipt for a transaction that's already there

If a transaction is already in your budget, typed in or from a bank statement, you can keep its receipt with it instead of adding a second one. You don't need AI for this.

1. Open the transaction you paid for, on the **Transactions** page or under its category on the **Month** page.
2. Press **Add a receipt…**, or **Replace the receipt…** if it has one, and choose a PDF or a photo of up to 10 MB. You'll see it in the editor. Nothing is saved yet.
3. If an admin has set up AI, you'll see **Reading the receipt…**, and then under **The receipt says**, anything on the receipt that's different from the transaction: the amount, the merchant, the payee, the day, or the categories. Press **Use** beside one to put it in the transaction, **Use all** for all of them, or **Skip** to leave the transaction as it is. A photo is read only if your household's AI model reads images.
4. Press **Save**. The receipt is kept with the transaction, with any changes you used.

To keep the transaction without the receipt you chose, press **Don't add it** before you save. Adding a receipt needs a connection.

### A receipt with things from more than one category

A big shop often mixes groceries, household things, and clothes. The AI may already have split the receipt into a part for each category. If it hasn't, you can split it yourself:

1. On the receipt's card, press **Split across categories**. You'll see two parts.
2. For each part, choose its category and type its amount. Split a part with another adult if you shared it. Each part has its own split.
3. Press **Add a category** for another part, or the cross at the top of a part you don't need (**Remove part 2**, for example) to take it away.
4. Under the parts, Lantern says how much of the total isn't in a category yet. **Add** works once the parts come to the receipt's total.
5. Press **Add**. The receipt becomes one transaction, a bill whose parts are its categories, and it shows the receipt. On **Transactions** it's one row, with its parts under the payee, such as "Groceries £160.00, Household £40.00".

## Split a cost with another adult

When you pay for something you share, split it as you add it.

1. In **Add transaction…**, press the other adult's name under **Split with**.
2. Choose **Equally**, **Amounts**, or **%**. Equally gives you any odd penny.
3. Press **Save**.

Your share counts in your budget and theirs counts in theirs, straight away. They see it on their **Transactions** page, filed under the same category to start with. Pressing it there lets them choose another category under **File your share under**, or **Send back** a share that isn't theirs, which puts the whole cost back in your budget.

## Balances and settling up

Open **Budget**, then **Balances**. For each adult you share costs with, you'll see who owes whom, such as **Sam owes you £100.00**. Under it is each month, with what's owed for that month or **Settled**. Press a month to see the splits and repayments behind it.

When someone pays the other back for a month:

1. Press **Settle up** beside the month. The amount starts as everything owed for that month.
2. Change the amount if they paid only part of it. Under **Day it was paid**, choose the day. It can be in another month, such as December 2 for November.
3. Add a note if you like, then press **Record**.

The month shows **Settled**, or what's left of it. If you add a split to that month later, it shows what's owed again.

To settle all the months at once, press **Settle everything**. If you record less than the whole amount there, it pays off the oldest months first.

A repayment counts as neither spending nor income in either budget, so your month's figures don't change. If you recorded one by mistake, open its month and press **Take back** beside it. Repayments that weren't for one month are listed under the months, in **Repayments toward the whole balance**.

## Paid back

Sometimes you pay for something and someone pays you back, such as a dinner for friends who send you their share. Tie the money you got back to what it paid back, and your budget counts only what you spent.

Say you paid £300 for the dinner, filed under Dining, and Kelly sent you £217 back, which you added as income. Once they're tied, Dining counts £83, and the £217 counts as neither income nor spending.

You can tie them from either side. From the money you got back:

1. Open **Budget**, then **Transactions**, and press the income, such as Kelly's £217. **Change the transaction** opens.
2. Under **Pays back…**, type part of the payee in **Search by payee**, such as "tres". You'll see your expenses from any month, the nearest day first, and the search finds older ones.
3. Press the one it pays back. The tie is made straight away. You'll see "Pays back Tres Amigos" with **Untie** beside it. You don't need to press **Save**.

From the expense, it works the same way. Press the expense, and choose the income under **Paid back by…**.

Both transactions still show their full amounts on **Transactions** and in a category's list, with a line under each that says what it's tied to, such as "Paid back £217.00 by Kelly Parker" under the dinner and "Pays back Tres Amigos" under the income. Only the totals change. The Month and Year pages, the charts, and Home's **This month** card count what wasn't paid back.

### Several at once

One income can pay back several expenses, such as one transfer from Kelly for a dinner and the cinema. Several incomes can also pay back one expense, such as three friends each sending their part of a dinner.

1. Make the first tie as above. The transaction now shows **Also pays back…**, or **Also paid back by…** on an expense.
2. Search for the next one and press it. Each tie gets a line of its own, with its own **Untie**.

When the money back doesn't cover everything, the ties take from it in the order you made them. A £100 transfer tied first to a £60 dinner and then to a £70 cinema trip pays back £60 of the dinner and £40 of the cinema, so £30 of the cinema still counts as spending. The transfer's lines say "Pays back £60.00 of Tres Amigos" and "Pays back £40.00 of Cinema".

### Untie them

Press **Untie** on a tie's line, under either transaction or inside it under **Pays back…** or **Paid back by…**. That tie comes undone, and what it paid back counts in full again. A transaction's other ties stay.

A tie also comes undone by itself when:

- either transaction is deleted;
- either one is moved to a category of the other kind, such as the income moved to a spending category;
- the import that added either one is undone with **Undo import**.

### What to know

- **No chains.** One income can pay back several expenses, or several incomes one expense, but not both at once. Once Kelly's transfer pays back the dinner and the cinema, nobody else's money can also be tied to the cinema, and the cinema says so. Lantern doesn't offer anything it can't tie, or anything with nothing left to pay back.
- **Only your own.** You can tie only transactions you paid or received yourself. Someone you share your budget with doesn't see the tie, and sees both at their full amounts.
- **Any month.** The choices come from every month, the nearest day first. Only the nearest few are listed, so type part of the payee to find one further away. Offline, only the transactions already on your device are searched.
- **Splits.** If you split the expense with another adult, only your own share is paid back. Their share counts in their budget as before, and what's owed between you doesn't change. If the money back is more than your share, the rest counts as income.
- **Each in its own month.** A dinner in November paid back in December lowers November's Dining and December's income, each in its own month.
- **Offline too.** Tying and untying work without a connection, and are saved when you're back online.

## The Month, Year, and Transactions pages

![The budget's Month page: quick add for what you spend, then At a glance with income, expenses, what's left over, and the savings rate, each against the plan](./images/budget.webp)

- **Month**: **At a glance** compares your income, spending, and what's left over with the plan, then a few insights (anything over budget, your biggest expense, what's left to spend), a chart of planned against actual spending, and a table for each category. Press a category's name to see its transactions.
- **Year**: the year so far against the year's plan, charts of income against expenses and of where the money went, and a table of every category by month. Press a month's figure to open that month.
- **Transactions**: every transaction in the month, which you can search by payee or memo and filter by category, who paid, or where it came from.

Use the arrows at the top to move between months or years. The menu beside them switches between your own budget, a budget shared with you, and **Household**, which adds up yours and those shared with you.

Your repeats are listed on the **Setup** page. There you can change a repeat's amount or day, or **Stop** it. Stopping one leaves the copies already added where they are.

## On Home

Adults can add a **This month** card to Home. It shows what's left to spend, anything over budget, what's owed between you, and when you last entered something. Made taller, it charts what you've spent so far this month against a straight line to the month's plan, so you can see whether you're ahead of it. Press **Customise** on Home, turn on **Show This month**, and press **Save**. It never appears on a wall display.

To choose what the card shows, press the sliders button at its top right. Turn on **Earned** to see this month's income beside what's left to spend, or turn off anything you don't want to see. What's left to spend always shows. Your choice is kept on that device, so set it on each phone or computer you use.

## Common problems

- **There's no Budget in the sidebar.** The budget is off, or you're signed in as a child or contributor. Ask an admin to turn it on in **Settings** → **Household**.
- **"The budget is switched off."** An admin turned it off. Everything you entered is kept, and comes back when it's turned on again.
- **A split says the shares come to more than the total.** With **Amounts** or **%**, the other adults' parts add up to more than the total. Lower them until your part is zero or more.
- **An imported statement shows no transactions, or the wrong amounts.** Check **Columns** on the import page: the date format, the amount column, and whether money out is written negative or positive. A file that isn't a bank's CSV export can't be read.
- **There's no Receipt… button.** AI is off. An admin can set it up under **Settings** → **AI**.
- **There's no Add a receipt… in a transaction.** Only the person who paid a transaction can add its receipt.
- **The transaction I want to tie isn't offered.** It's already tied, it's the same kind (two expenses can't be tied), or someone else paid it. Type part of its payee in **Search by payee**, since only the nearest few are listed before you search. Offline, only what's on your device is searched.
- **I can't change a transaction someone else split with me.** Only the person who paid can change or delete it. You can file your share under another category, or send it back.

## Next

See [Household settings](settings.md) for the other features an admin can turn on, or [Home](home.md) to arrange Home's cards.
