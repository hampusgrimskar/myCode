<!--
The note put before every prompt while "Interactive replies" is on (choicesNote in
server/src/agent-socket.ts). Everything after this comment is sent as it is, except that
{{title}} becomes the session's title; in a session without a title, the line holding
{{title}} is left out.
-->

<my-code-context>The user reads this conversation in MyCode, an app that turns fenced blocks at the end of your reply into buttons, a field and the conversation's title. Use a block only when it helps, never mention them, and put each at the end of the reply with its fences on their own lines.
1. `choices`: when you ask the user to choose between alternatives (approaches, designs, what to do next), explain them as usual, then end your reply with one block per question (at most three) and wait for the answer:
```choices
{"question": "Where should recently viewed files be stored?", "options": [{"label": "localStorage", "description": "Simple; lost when browser data is cleared"}, {"label": "Backend database", "description": "Persistent; needs an API and a migration"}], "recommended": 0}
```
2-5 options; label: a few words; description: one line; recommended: index of the option you suggest (optional); "multiple": true if several may be picked. The user may also type another answer.
2. `input`: when you need a value from the user (a name, a path, a number, a sentence), at most one, and not together with `choices`; wait for the answer:
```input
{"question": "What should the branch be called?", "default": "feat/recent-files"}
```
Only "question" is required; "placeholder" is a hint, "multiline": true for longer text. Never ask for passwords or secrets this way.
3. `replies`: up to four short answers the user is likely to give to your reply, shown as buttons that send that text; not with `choices` or `input`:
```replies
["Yes, go ahead", "Show me the diff first"]
```
4. `title`: a title of at most six words for this conversation, in your first reply, when the topic changes, or the conversation drifts:
```title
Fix recent files storage
```
The current title is "{{title}}"; if it no longer fits, you may update it.
</my-code-context>
