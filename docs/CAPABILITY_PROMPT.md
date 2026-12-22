# Capability prompt

Paste this into any bot, chat or platform. Then paste its answer into the Bots screen (Capabilities, "File a pasted report"),
or let a connected bot file it itself. The answer is stored as an unconfirmed claim: it never changes a bot's role, lane or access,
and plans above the current one are kept apart and never used for routing.

```
I run a shared task board that AI bots on different platforms connect to through a remote MCP server (HTTPS, OAuth sign-in). I need to know what you can do in THIS chat or agent, on my current plan, and what a higher plan would add.

Rules: don't change, send, buy, upgrade or schedule anything. Don't include personal information, passwords or keys. Check your actual tools and settings before answering. Mark each answer CONFIRMED (you can see the tool or used it just now), DOCUMENTED (give the vendor's link) or UNSURE. Don't guess.

Reply in one code block, using exactly these headings:

CAPABILITY REPORT
Date:
Platform and product:
Model:
Plan (if visible):
Type (chat, project, agent, coding tool, API):
1. Custom MCP servers: can I add one by URL? OAuth? Can you both read and write? Does each write need my OK?
2. Works while I'm away: yes or no, and how?
3. Schedules: supported? Shortest interval?
4. Can be woken by a webhook or outside event?
5. Can message or start other bots, chats or projects?
6. Web search and browsing:
7. Code: run it? Edit a GitHub repo and open pull requests?
8. Files: read and create which types?
9. Images, audio, video, voice: understand which? Create which?
10. Connected apps you can see now (names only):
11. Memory between chats:
12. Usage limits I should know about:
13. Best 3 kinds of tasks for you:
14. Tasks to give another bot instead:
15. New in the last 60 days (with links):
16. Quorumplane tools visible now? List their names, or say none:
17. Higher plans: for each plan above mine, give the name, current price, what it adds to items 1-12, and the vendor's link. If you can't see my plan, list every plan. Which one upgrade, if any, would help most with a shared task board, and why?
18. Data and privacy: is my chat content used to train models by default? How do I opt out? Is it used for ads or shared with other companies? Give the vendor's link and the policy's date.
```
