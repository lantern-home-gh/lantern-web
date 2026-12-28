---
title: "Setting up AI (optional)"
description: "Let AI read school letters, fixtures, and notes into events, list items, and meals, with Anthropic's Claude or a model on your own computer. Or leave it off."
sidebar:
  order: 16
---

AI is optional, and off until an admin turns it on. While it's off, Lantern shows no AI anywhere and sends nothing to one. Turned on, it saves typing:

- **Import with AI:** paste a school newsletter, a club's fixtures, or a shopping note, or send a PDF or a photo of one, and the AI finds the events, list items, and meals in it. Nothing is added until an adult checks them and chooses **Add**.
- **Meal ideas:** **Ask AI for ideas** when planning a meal ([Planning meals](../use/meals.md)).
- **Recipes from TikTok, Instagram, and Facebook captions** and YouTube descriptions written in sentences ([Recipes](../use/recipes.md)).
- **Duplicate products:** a second look at products that may be one thing under two names ([Products and stores](../use/products.md)).
- **The household's inbox:** emails without an invite go to **Import with AI** ([Setting up the household's inbox](inbox.md)).

**What you need first:**
- you signed in as an admin;
- one of these:
  - **Anthropic (Claude):** an account in Anthropic's Console, which pays for what it uses. What the AI reads leaves your home for Anthropic's servers;
  - **a model on your own computer,** such as Ollama or LM Studio. Everything stays at home, but it needs a capable computer. On one without a graphics card, answers are slow.

## Use Anthropic (Claude)

1. In Anthropic's Console, make an API key, and copy it.
2. In Lantern's sidebar, under **Settings**, choose **AI**.
3. Under **Provider**, choose **Anthropic (Claude), in the cloud**.
4. Leave **Model** as Lantern suggests, `claude-opus-5-5`, Anthropic's current default.
5. Paste the key into **API key**.
6. Choose **Test and save**.

   Lantern sends one small test request, then shows **On:** with the provider and model. **Import with AI** appears in the sidebar.

The key is stored encrypted and never shown again. Claude reads photos, so **Reads images** starts on.

## Use a model on your own computer

Lantern works with any server that offers an "OpenAI-compatible" address, which Ollama, LM Studio, and vLLM all do.

1. Start the server, and load or download a model in it. In Ollama, for example, `ollama pull llama3.2`.
2. In Lantern's sidebar, under **Settings**, choose **AI**.
3. Under **Provider**, choose **A server of your own, such as Ollama or LM Studio**.
4. Type its address into **Server address**, ending in `/v1`:

   |Server|Address|
   |---|---|
   |Ollama|`http://<computer>:11434/v1`|
   |LM Studio|`http://<computer>:1234/v1`|
   |vLLM|`http://<computer>:8000/v1`|

   `<computer>` is the name or address of the computer the server runs on, such as `192.168.1.30`. Not `localhost`: to Lantern, that means Lantern itself.

5. Type the model's name into **Model**, as the server names it, such as `llama3.2`.
6. Leave **API key** empty, unless the server asks for one.
7. Turn on **Reads images** only if the model reads photos, such as `llama3.2-vision`.
8. Choose **Test and save**.

   Lantern sends one small test request, then shows **On:** with the model.

### Or run Ollama beside Lantern

Lantern can run Ollama for you, on the same computer, reachable only by Lantern.

1. On the computer Lantern runs on, go to the `lantern` folder, and open its settings file:

   ```sh
   cd ~/lantern && nano .env
   ```

2. Add this line at the end:

   ```text
   COMPOSE_PROFILES=ai
   ```

3. Save with **Ctrl+O** and **Enter**, and close the editor with **Ctrl+X**.
4. Start it:

   ```sh
   docker compose up -d
   ```

   You see `ollama` start beside Lantern's other parts.

5. Download a model into it. This takes a few minutes, and a few GB of disk:

   ```sh
   docker compose exec ollama ollama pull llama3.2
   ```

6. In **Settings → AI**, follow steps 3 to 8 above, with the **Server address** `http://ollama:11434/v1` and the **Model** `llama3.2`.

A model on your own computer can take a minute or two to answer. Lantern waits up to two minutes. If Lantern sits behind a reverse proxy, let requests take longer than that, or the proxy gives up first ([Reverse proxy and HTTPS](../reverse-proxy.md)).

## Import something with AI

For adults and admins.

1. In the sidebar, choose **Import with AI**.
2. Paste the text into **Text**, such as a school newsletter.

   Or, under **Or a PDF or photo**, choose a **File**, up to 10 MB, and choose **Read the file**.

3. Choose **Read with AI**.

   You see **Reading…**, then **Ready to review**, with what the AI found: **Events**, **List items**, and **Meals**.

4. Check each one. Change anything that's wrong, and turn off what you don't want. Choose a list for each item, and a slot for each meal, where the AI couldn't tell.
5. Choose **Add**, such as **Add 6 things**.

   Lantern says what it added. They're on the calendar, lists, and meal plan.

Imports, and the files sent with them, are deleted after 30 days.

## What the AI is sent

The same whichever provider you choose. With Anthropic, it leaves your home. With your own server, it goes only there.

- What an adult imports: the text pasted, an email's text, a PDF's text, or a photo.
- For meal ideas: the recipe box's titles and tags, and the household's food preferences.
- For recipes: a TikTok, Instagram, or Facebook post's caption, or a YouTube video's description, when someone asks the AI to read it.
- For duplicate products: the names and sections of products that might be one thing.
- With each: today's date, the household's time zone, and the names of its members, lists, and meal slots, so the AI can say "for Maya" or "on the Grocery list".

Nothing else is sent: no calendar, chores, photo library, addresses, or passwords.

## Turn AI off

1. In **Settings → AI**, choose **Turn AI off**, then confirm.

   Lantern deletes the key, and AI leaves every screen. Events, items, and meals already added stay.

## Common problems

- **"The AI refused Lantern's key."** Check the key was copied whole, and that the Anthropic account has credit. Paste it again and choose **Test and save**.
- **"The AI doesn't know the model chosen."** Check the **Model** is spelled as the server names it. For Ollama, it must be downloaded first.
- **"Lantern couldn't reach the AI."** For your own server, check the **Server address**, that the server is running, and that you didn't use `localhost`.
- **"This AI model doesn't read images."** Choose a model that reads photos, and turn on **Reads images**. Or paste the text instead.
- **"Lantern couldn't read that file."** A scanned PDF has no text in it. Send a photo of it instead, or paste the text.
- **"The AI's answer couldn't be used."** Try again, or with less text at a time. Small models get this more often.

**Next:** [Linking with another household](linked-households.md).
