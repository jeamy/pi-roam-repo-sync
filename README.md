# Repo Sync

Shows how your GitHub repositories on one or more machines stand against GitHub, and pulls, pushes or merges them on a
click. A plugin for Pi Roam, in English and German.

## Install

In Pi Roam on the Plugins page › **Add plugin**, or in a terminal:

```sh
pi-roam plugin install git:github.com/jeamy/pi-roam-repo-sync
```

A plugin's server part runs with access to all data of your Pi: only install what you trust.

Then **+ New** › Repo Sync.

## What it does

- **Check GitHub** fetches every repository and shows its branch, commits to pull (↓) and push (↑), and uncommitted
  files. Clones of one GitHub repository on several machines share a row.
- An open page checks by itself when a machine's state is 15 minutes old. That only fetches; nothing is pulled, pushed or
  merged without a click.
- **A click on a repository** folds out its uncommitted files, and a click on a file its `git diff` to the last commit.
  `.env` files are listed, their contents never shown.
- **Pull** only fast-forwards. **Push** never forces. **Merge** (both sides have new commits) needs a clean working tree
  and takes itself back on conflicts, naming the files; the merge is pushed only when you press Push.
- **Sync all** pushes or pulls a repository on every machine until they are equal. It stops where a merge is needed.
- **Pull all** and **Push all** list what they will do and ask first.
- It never commits, stashes or discards changes.

**Every Editor of the place may use the buttons and see files and diffs, on all machines set up**, whatever their own
rights there: the commands run as the user Pi runs as. A Viewer sees the last state read.

## Settings

Without any it shows the machine Pi runs on, with the repositories in the usual folders (`~/projects`, `~/code`, `~/src`
and the like). For more, the owner of the Pi writes `~/.config/pi-roam-plugins/repo-sync.json` on that machine:

```json
{
	"machines": [
		{ "name": "laptop", "hostname": "laptop", "ssh": "laptop", "roots": ["~/code"] },
		{ "name": "desk", "hostname": "desk", "ssh": "me@desk", "roots": ["/work", "~/code"] }
	],
	"groups": {
		"Websites": ["shop", "blog"],
		"Tools": ["dotfiles"]
	}
}
```

> **Tip: ask your agent.** You don't have to write this by hand. In a session on that machine, say for example:
> *"Set up the Repo Sync plugin for this machine and my laptop. Read its README first, suggest groups for my repositories, and show me the file before you write it."*
> The agent can also explain each setting. Read the file before you rely on it.

- `roots`: repositories are found right in a folder or one level below it, and only those whose `origin` is on GitHub.
- `ssh`: the host the machine is reached over, from the `~/.ssh/config` of the user Pi runs as, without a password
  prompt. The machine whose own `hostname` is given is read directly, so the same file works on each. Every machine uses
  its own GitHub key and needs `bash` and `git`; it is made for Linux.
- `groups`: folder or repository names by title, in this order. The rest is under "Other repositories".

Load the page again after a change.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test
npm run test:page
```

Run them with Node 26.15 or newer.

## License

[MIT](LICENSE)
