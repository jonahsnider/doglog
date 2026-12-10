---
title: Connecting an AI agent
description: Let an AI agent build dashboards in DogLog Studio or work with your team in DogLog Cloud.
# Unlisted until Studio launches: not in the sidebar, site search, or search engines
sidebar:
  hidden: true
pagefind: false
head:
  - tag: meta
    attrs:
      name: robots
      content: noindex
---

This guide shows you how to connect an AI agent to DogLog Studio or DogLog Cloud. For the commands each connection offers, see [AI agent commands](/reference/ai-agent-commands).

## Choose a connection

To work in Studio, use the first option your agent supports:

1. **The `doglog` command**, if your agent can run terminal commands, such as a coding agent on your computer.
2. **Studio desktop's MCP server**, if your agent can't run terminal commands.
3. **Studio on the web**, if your agent runs in your browser and you can't use the desktop app.

To work with your Cloud team, its runs, and its Cloud dashboards without Studio open, connect to **Cloud**. Studio's own connections can do the same while Studio is signed in to Cloud. Cloud also works for agents that don't run on your computer and for agents the whole team shares, such as a team chat bot. An agent can connect to Cloud and Studio at the same time.

## Use the `doglog` command

1. On macOS, open Settings in Studio and choose **Install `doglog` command**. On Windows and Linux, Studio installs it for you.
2. Tell your agent to run `doglog --help`, which lists the commands and how to use them.

## Connect to Studio desktop

1. On macOS, install the `doglog` command as in [Use the `doglog` command](#use-the-doglog-command).
2. In Studio's Settings, under **AI agents**, choose **Local MCP**, then choose **Add to** your agent. If your agent isn't listed, copy the MCP config shown there into its settings.

## Use Studio on the web

Open Studio in a browser with WebMCP. Studio offers its commands to the browser's agent while the tab is open.

## Connect to Cloud

You need a Cloud account, and your agent asks you to sign in when it connects. If you aren't on a team yet, the agent can create one or join one with an invite link.

1. In Studio, open Settings, and under **AI agents** choose **Remote MCP**.
2. Add the MCP server URL to your agent, or use the button there for your agent.
3. Your agent opens Studio to finish connecting. If you're a team admin, choose who will use it:
   - **Just me** if the agent should act as you.
   - **Everyone on** your team if the whole team shares the agent, such as a team chat bot.
4. Choose **Connect**.

To disconnect an agent, open the Cloud page, find the agent under **Connected agents**, and choose **Disconnect**.
