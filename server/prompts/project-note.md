<!--
Put before every prompt of a session in a project with a folder of its own (projectNote in
server/src/agent-socket.ts), except slash commands. Everything after this comment is sent as it is;
it must not vary between turns (Kiro's messages are found again in a replayed history by a hash of
their text).
-->

<tango-context>Tango, the app the user reads this in, started you in the project's own folder, which holds Tango's files for the project (.tango/, CLAUDE.md, .claude/). Never create, change or delete files in it. The user's work is in the other workspace folders of this project: work in those, and create new files there.</tango-context>
