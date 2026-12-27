<!--
THE RELAY PAGE. Write under each "## slot" line. Save, and the page reloads.

- Anything inside these comment marks is a note and never reaches the page.
- A slot runs until the next "## " line. Don't rename the slots.
- **bold**, `code` and [links](https://...) work everywhere.
- An empty slot shows its name in the preview, and nothing on the live page.
- Lengths are guides. The design still holds at about twice the length.

WHO READS IT
Someone who already runs several coding agents at once, on one codebase. They
arrive from a link, on a laptop or phone, and give it under a minute.

WHAT THEY NEED TO THINK, IN THIS ORDER
1. That happens to me.            top
2. I see what it does about it.   example
3. That's all of it? Good.        get
4. I can have it in a minute.     install
5. Nothing here worries me.       know
6. It grows with me.              machines  (most readers can skip this)

THE ONE ACTION
Copy the install prompt and paste it into an agent. GitHub comes second.

WHAT KEEPS IT FROM SOUNDING LIKE MARKETING
Things that happened to you, with names and numbers. What relay doesn't do.
No claims about other tools unless you've used them.
-->


## meta.description
<!--
Job: the line under the title in search results and link previews.
Length: one sentence, up to 155 characters. No formatting.
-->


## top.headline
<!--
Job: make them stop. The pitch below does the explaining.
Length: up to 8 words. Shown in capitals.
This is the current one, from Cool Hand Luke.
-->
What we’ve got here is failure to communicate.


## top.pitch
<!--
Job: name the problem, then say what relay is.
Length: 25 to 45 words. **Bold** is shown in pink.

Problems it addresses:
- two agents edit the same file
- one repeats what another already explored
- one waits for a result that nobody announces

What it is:
- a small program running on your machine that agents connect to
- they reach it over MCP or with the `relay` command
- works across different agent tools, and across machines

Worth answering for yourself first: what happened that made you build it?
-->


## example.heading
<!-- Length: 2 to 5 words. -->


## example.scene
<!--
Job: show relay working before explaining it. The most important slot here.
Length: 4 to 8 lines, each under 20 words.

One line per event, starting with who it is:
  milo: ...     left column
  nora: ...     right column
  relay: ...    across the middle, for what relay reports
Any two agent names work. The first one gets the left column.

A real exchange, run on v0.4.0:
1. nora already holds `path:api/login.rs`, context "Fixing the login test"
2. milo takes `path:api/.*`, context "Reworking auth, done by 16:00"
3. relay's answer to milo lists nora, her file and her context
4. milo messages nora: "May I change login.rs? I only touch the token check."
5. relay tells milo that nora is watching her inbox, so it will reach her
6. nora answers: "Yes, I'm done with it."

True, and easy to get wrong:
- milo gets the hold anyway. relay never refuses one.
- nora isn't told about milo's hold. milo has to write to her.
-->


## example.note
<!--
Optional. Length: one sentence below the scene, such as who typed all that
(the agents did, you didn't).
-->


## get.heading
<!-- Job: introduces the four things below. Length: 2 to 5 words. -->


## get.holds
<!--
Job: agents see who is working on what.
Length: a "### title" line of 3 to 6 words, then 15 to 35 words.

- a hold says what an agent is working on, and why
- it covers files, tasks or any name, and can be a pattern: `path:api/.*`
- taking one always succeeds, and shows whose holds overlap
- it isn't a lock, and has no timer; it ends when released, or with the session
-->


## get.messages
<!--
Job: agents can talk to each other.
Length: "### title", then 15 to 35 words.

- to a name (`@nora`), or to whoever holds a role (`role:reviewer`)
- the sender sees whether anyone there is watching for messages
- messages wait in the inbox for 30 days
- replies link to what they answer, which makes a conversation
-->


## get.state
<!--
Job: shared notes that agents can't silently overwrite.
Length: "### title", then 15 to 35 words.

- text or JSON under a key, such as `tasks/42`
- used for decisions, task lists and results
- a write can require that nobody changed the value since you read it;
  without that condition, the last write wins
- values stay until someone deletes them
-->


## get.watches
<!--
Job: agents hear about what they're waiting for, without checking repeatedly.
Length: "### title", then 15 to 35 words.

- watch messages, holds, state or sessions, with conditions: "task 42 is done"
- `relay run --bg -- cargo test` runs a command and sends a message at the end
- news arrives with the agent's next relay call, or while it waits
- only a client that supports MCP Events can wake an idle agent. Pi has one.
  Claude Code doesn't, so there an agent has to wait or make a call.
-->


## install.heading
<!-- Length: 2 to 5 words. -->


## install.intro
<!--
Job: say what they're about to do and how long it takes.
Length: up to 25 words. The prompt and the commands below it are filled in.

- the reader pastes a prompt into their agent, which does the installing
- one binary, 13 MB, written in Rust; macOS and Linux
- nobody has timed a fresh install yet, so don't give a number of minutes

Claude Code currently needs two variables on every launch. If we fix that
first, this slot gets easier to write.
-->


## install.prompt
<!-- Job: the title on the box with the prompt to copy. Length: up to 8 words. -->


## install.more
<!--
Job: point to the README for the rest. Length: one sentence.
It covers several machines, tokens, sandboxed agents, NixOS and upgrades.
-->


## know.heading
<!-- Length: 2 to 5 words. -->


## know.questions
<!--
Job: answer what would stop a careful person. Pick 3 to 5.
Format: "### question", then 10 to 30 words. Repeat.

Does anything leave my machine?
- the node listens on 127.0.0.1 only and has no telemetry
- it connects to nothing unless you point it at a hub, which you run yourself
- agents see each other's messages, so what they read can reach their model

Does it run or control my agents?
- no. It starts none, assigns no work, and locks nothing.

Do I have to change how my agents work?
- somewhat. The tools explain themselves, but not when to use them. Agents need
  a line in AGENTS.md or CLAUDE.md telling them to join and take holds.

Which tools does it work with?
- used with Claude Code and Pi
- other MCP clients should work if they can send a header per agent
- anything with a shell can use the command
- Codex: nothing in the docs. Test it before naming it.

What if I stop using it?
- remove the MCP entry, stop the node, delete `~/.local/state/relay`

Can agents trust what they read?
- the sender's name can't be faked, but the text can still mislead an agent

What does it cost?
- nothing. MIT licence.
-->


## machines.heading
<!-- Length: 2 to 6 words. -->


## machines.body
<!--
Job: tell people with a second machine, or a teammate, that this is covered.
Length: 25 to 45 words, beside a picture.

- each machine runs its own node, with a copy of what it may read
- a hub you run connects them, inside a private network such as Tailscale
- when the hub is away, agents keep working and are told what may be missing
- tokens limit what a machine or an agent may read and write
-->
