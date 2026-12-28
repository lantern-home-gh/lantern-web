# AI extraction fixtures

Recorded-style answers for `extract.int.test.ts` (AI-3's acceptance: extraction is tested with recorded model responses). Each is the body a provider answers with, as its API documents. The model's answer to `newsletter.txt` is inside: a school newsletter with a trip, a weekly class, a bake sale, two things to buy, and a lunch.

|File|What it is|
|---|---|
|`newsletter.txt`|The material: a school newsletter for the Rivera family (Maya and Leo)|
|`anthropic-newsletter.json`|Anthropic's Messages API answer: the proposals as the text of one block, as structured output gives them|
|`openai-newsletter.json`|An OpenAI-compatible chat completion, as a local model answers: the same proposals in a Markdown code fence|
|`openai-impossible-date.json`|The same answer with the trip on 31 November, which extraction must refuse and ask about again|

The proposals: the trip on 12 November 09:00 to 15:30 for Maya, swimming every Tuesday from 3 November for "leo" (in lower case, matched to Leo), the bake sale all day on 20 November for no one in particular, paper plates for the Grocery list, napkins for a "Party things" list the household doesn't have, and sandwiches for lunch on the trip day.

## Captions (AI-6)

Recorded-style answers for `recipe-text.test.ts` and the `import-url/ai` route test. The material, `caption.txt`, is the caption of `packages/core/src/recipes/fixtures/tiktok-prose.html`: a garlic butter shrimp pasta in sentences, with no lines the caption rules read.

|File|What it is|
|---|---|
|`caption.txt`|The caption, alone, as the provider is sent it|
|`anthropic-caption.json`|Anthropic's answer: the recipe as the text of one block|
|`openai-caption.json`|An OpenAI-compatible answer: the same recipe in a Markdown code fence|
|`openai-invented-ingredient.json`|The same answer with "100ml double cream", which the caption never names: the checks refuse it and ask again|
|`openai-no-recipe.json`|`found: false`, for a caption without a recipe|

The recipe: "Garlic butter shrimp pasta", 2 servings, 15 minutes' cooking, six ingredients in the caption's words, and four steps.

## Receipts (BUD-8)

Recorded-style answers for the receipt tests in `extract.test.ts`. The material, `receipt.txt`, is a made-up warehouse club receipt in the layout such receipts have (#1247): two pages as pdf.js reads them, no merchant name in the text (it's in the logo), a quantity line before its item, two coupon lines, one taxable item, the payment on page 2, and the day as MM/DD/YYYY. Its items less coupons come to the subtotal, 66.42, with 1.52 tax on the paper towels, 67.94 in all, and 8 items sold.

|File|What it is|
|---|---|
|`receipt.txt`|The receipt's text, as a PDF's text layer gives it|
|`anthropic-receipt.json`|Anthropic's answer: one spending proposal, the payee inferred as "Warehouse club, Springfield #482", 67.94, Groceries|
|`openai-receipt.json`|An OpenAI-compatible answer, fenced: the branch line as the payee and "groceries" in lower case, matched to Groceries|
|`openai-receipt-comma.json`|The same answer with the total as "67,94", which extraction refuses and asks about again|
