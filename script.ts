// The shell script every machine runs (`bash -s`): it finds the repositories, reads how they stand, and pulls, pushes or
// merges one. It never forces a push, never stashes or discards changes, and takes a merge with conflicts back.

/** Separates a line's fields. */
export const SEP = "\x1f";

/**
 * Arguments: `scan <root>...` or `act <pull|push|merge|sync> <repository> <root>...`. Prints a `REPO` line per
 * repository and, for `act`, one `RESULT` line before it. `files <repository> <root>...` and
 * `diff <repository> <file> <path before a rename, or empty> <bytes at most> <root>...` print git's own answer between
 * `OK` and `END`; they only read.
 */
export const SCRIPT = String.raw`
export LC_ALL=C.UTF-8 GIT_TERMINAL_PROMPT=0 GIT_EDITOR=true GIT_SSH_COMMAND='ssh -o BatchMode=yes -o ConnectTimeout=10'
unset SSH_ASKPASS GIT_ASKPASS GIT_DIR GIT_WORK_TREE

one_line() { tr '\n\r\t\037' '    ' | sed -E 's#//[^/@ ]*@#//#g' | cut -c1-"$1"; }

is_github() {
	case "$(git -C "$1" remote get-url origin 2>/dev/null)" in
		*github.com:* | *github.com/*) return 0 ;;
	esac
	return 1
}

in_progress() {
	local dir
	dir=$(git rev-parse --absolute-git-dir) || return 1
	[ -e "$dir/MERGE_HEAD" ] || [ -d "$dir/rebase-merge" ] || [ -d "$dir/rebase-apply" ] || [ -e "$dir/CHERRY_PICK_HEAD" ]
}

counts() {
	ahead= behind=
	upstream=$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null) || { upstream=; return; }
	read -r ahead behind < <(git rev-list --left-right --count 'HEAD...@{u}' 2>/dev/null)
}

tracked_changes() { GIT_OPTIONAL_LOCKS=0 git status --porcelain --untracked-files=no --ignore-submodules=all 2>/dev/null | wc -l; }

row() {
	cd "$1" || return 0
	is_github "$1" || return 0
	local error= busy= branch upstream ahead behind changed untracked last
	if [ "$2" = fetch ]; then
		error=$(timeout 60 git fetch --quiet 2>&1) && error= || error=$(printf '%s' "$error" | one_line 300)
	fi
	in_progress && busy=1
	branch=$(git symbolic-ref --short -q HEAD)
	counts
	changed=$(tracked_changes)
	untracked=$(GIT_OPTIONAL_LOCKS=0 git ls-files --others --exclude-standard 2>/dev/null | wc -l)
	last=$(git log -1 --format='%cI %s' 2>/dev/null | one_line 160)
	printf 'REPO\037%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\037%s\n' "$1" \
		"$(git remote get-url origin | one_line 300)" "$branch" "$upstream" "$ahead" "$behind" "$changed" "$untracked" \
		"$busy" "$last" "$error"
}

result() { printf 'RESULT\037%s\037%s\n' "$1" "$(printf '%s' "$2" | one_line 600)"; }

do_pull() {
	local out
	if out=$(timeout 120 git -c merge.autostash=false merge --ff-only '@{u}' 2>&1); then result pulled; else result failed "$out"; return 1; fi
}

do_push() {
	local out branch remote target
	branch=$(git symbolic-ref --short -q HEAD)
	remote=$(git config "branch.$branch.remote")
	target=$(git config "branch.$branch.merge")
	if out=$(timeout 120 git push "$remote" "HEAD:$target" 2>&1); then result pushed; else result failed "$out"; return 1; fi
}

do_merge() {
	local out files
	if out=$(timeout 120 git -c merge.autostash=false merge --no-edit '@{u}' 2>&1); then result merged; return; fi
	files=$(git diff --name-only --diff-filter=U)
	if in_progress; then git merge --abort || { result stuck "$out"; return 1; }; fi
	if [ -n "$files" ]; then result conflict "$files"; else result failed "$out"; fi
}

act() {
	local out upstream ahead behind
	cd "$2" || { result failed "$2"; return; }
	in_progress && { result busy; return; }
	out=$(timeout 60 git fetch --quiet 2>&1) || { result failed "$out"; return; }
	counts
	[ -n "$ahead" ] || { result no_upstream; return; }
	case "$1" in
		pull)
			[ "$behind" -gt 0 ] || { result nothing; return; }
			[ "$ahead" -eq 0 ] || { result diverged; return; }
			do_pull ;;
		push)
			[ "$ahead" -gt 0 ] || { result nothing; return; }
			[ "$behind" -eq 0 ] || { result diverged; return; }
			do_push ;;
		merge)
			[ "$behind" -gt 0 ] || { result nothing; return; }
			[ "$(tracked_changes)" -eq 0 ] || { result dirty; return; }
			do_merge ;;
		sync)
			if [ "$ahead" -gt 0 ] && [ "$behind" -gt 0 ]; then result diverged
			elif [ "$behind" -gt 0 ]; then do_pull
			elif [ "$ahead" -gt 0 ]; then do_push
			else result nothing; fi ;;
		*) result failed "unknown action" ;;
	esac
}

read_git() { git --no-optional-locks -c core.fsmonitor=false -c core.quotePath=false "$@"; }

changed_files() { read_git status --porcelain=v1 -z --untracked-files=all --ignore-submodules=all; }

# A path is a name here, never a pattern. Only a file git lists as new is read outside of its index.
file_diff() {
	local file="$1" from="$2" base=HEAD
	local flags="--no-ext-diff --no-textconv --no-color --src-prefix=a/ --dst-prefix=b/"
	if [ -n "$(read_git ls-files --others --exclude-standard -- ":(literal)$file")" ]; then
		if [ -f "$file" ] || [ -L "$file" ]; then read_git diff $flags --no-index -- /dev/null "$file"; fi
		return 0
	fi
	git rev-parse --verify --quiet HEAD >/dev/null || base=--cached
	if [ -n "$from" ]; then
		read_git diff $flags -M "$base" -- ":(literal)$from" ":(literal)$file"
	else
		read_git diff $flags "$base" -- ":(literal)$file"
	fi
}

known() {
	local path="$1"
	shift
	repos "$@" | grep -Fxq -- "$path" && is_github "$path"
}

repos() {
	# ~/ is this machine's home folder, whoever wrote the path; a folder that isn't there is left out.
	local root
	for root in "$@"; do
		shift
		case "$root" in "~/"*) root="$HOME/$(printf '%s' "$root" | cut -c3-)" ;; esac
		[ -d "$root" ] && set -- "$@" "$root"
	done
	[ $# -gt 0 ] || return 0
	find -H "$@" -mindepth 2 -maxdepth 3 \( -name node_modules -prune \) -o -name .git -print -prune 2>/dev/null |
		sed 's#/\.git$##' | sort -u
}

main() {
	local kind="$1" action path
	shift
	if [ "$kind" = scan ]; then
		export -f one_line is_github in_progress counts tracked_changes row
		repos "$@" | tr '\n' '\0' | xargs -0 -r -P 8 -n 1 bash -c 'row "$1" fetch' _
		printf 'END\n'
		return
	fi
	if [ "$kind" = files ]; then
		path="$1"
		shift
		known "$path" "$@" || { result unknown "$path"; return; }
		cd "$path" && printf 'OK\n' && changed_files && printf '\nEND\n'
		return
	fi
	if [ "$kind" = diff ]; then
		local file="$2" from="$3" most="$4"
		path="$1"
		shift 4
		known "$path" "$@" || { result unknown "$path"; return; }
		cd "$path" && printf 'OK\n' && file_diff "$file" "$from" | head -c "$most" && printf '\nEND\n'
		return
	fi
	action="$1" path="$2"
	shift 2
	if ! known "$path" "$@"; then result unknown "$path"; printf 'END\n'; return; fi
	act "$action" "$path"
	row "$path" no
	printf 'END\n'
}
main "$@" < /dev/null
exit 0
`;
