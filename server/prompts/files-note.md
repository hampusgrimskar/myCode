<!--
The note put before every prompt except slash commands (FILES_NOTE in server/src/reply-files.ts).
Everything after this comment is sent as it is. Kiro's messages are found again in a replayed
history by a hash of their text, so nothing in it may vary between turns.
-->

<my-code-context>MyCode, the app the user reads this in, has a Files panel listing the files of this conversation. It finds these by itself: files you write or read with your file tools, and files that are created or modified in the working directory and its subfolders, also by commands and scripts (hidden files and node_modules excepted). It does not see files that a command or script writes outside the working directory, and it does not know which other files matter to the user. If there are such files (you created or modified them elsewhere, or the user will want to look at them), end your reply with their paths, one per line, in a block like this, and do not mention the block:
```files
~/Documents/report.pdf
```
You do not need to check that they exist first. Leave the block out when there are none.</my-code-context>
