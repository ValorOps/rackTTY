# Vormux zsh integration (RKTTY-22).
#
# Vormux starts zsh with ZDOTDIR pointing at the folder holding this file, so
# zsh reads this instead of your own .zshenv. It puts ZDOTDIR back the way it
# was, sources your .zshenv, and for interactive shells adds two hooks. Your
# other startup files (.zprofile, .zshrc, .zlogin) then load from your own
# folder as usual. Nothing in your home folder is changed.
#
# The hooks print OSC 133 escape sequences (the "semantic prompt" markers
# several terminals understand). Vormux reads them to know when a command
# starts and finishes; they are never drawn on screen.
#   ESC ] 133 ; A BEL       a prompt is about to be shown
#   ESC ] 133 ; C ; cmdline=… BEL
#                           a command is starting (its output follows); the
#                           command line tells Vormux which program runs
#                           (RKTTY-32), e.g. so an idle nested ssh isn't
#                           mistaken for a stuck command
#   ESC ] 133 ; D ; n BEL   the command finished with exit status n
#
# Over SSH (RKTTY-32) Vormux puts this file in a temporary folder on the
# remote host for the length of the login only: VORMUX_RM names that folder,
# and it is deleted as soon as zsh has read this file.
#
# Builtins are called as `builtin x` so a user alias or function named
# printf, source, etc. can't change what this file does.

if [[ -n "${VORMUX_ZSH_ZDOTDIR+X}" ]]; then
  builtin export ZDOTDIR="$VORMUX_ZSH_ZDOTDIR"
  builtin unset VORMUX_ZSH_ZDOTDIR
else
  builtin unset ZDOTDIR
fi

if [[ -n "${VORMUX_RM-}" ]]; then
  command rm -rf -- "$VORMUX_RM"
  builtin unset VORMUX_RM
fi

{
  builtin typeset _vormux_file="${ZDOTDIR-$HOME}/.zshenv"
  [[ ! -r "$_vormux_file" ]] || builtin source -- "$_vormux_file"
} always {
  builtin unset _vormux_file

  # Only interactive shells get hooks; scripts run by this zsh stay untouched.
  if [[ -o interactive ]]; then
    builtin typeset -gi _vormux_running=0

    # Runs before every prompt. Added now, before your .zshrc, so it is the
    # first precmd hook and `$?` is still the command's exit status.
    _vormux_precmd() {
      builtin local ret=$?
      if (( _vormux_running )); then
        builtin printf '\e]133;D;%s\a' "$ret"
        _vormux_running=0
      fi
      # OSC 7: the current folder, so a scratch shell can open there.
      builtin printf '\e]7;file://%s%s\a' "${HOST}" "${PWD}"
      builtin printf '\e]133;A\a'
    }

    # Runs after you press Enter, just before the command line executes.
    # $1 is the command line; control characters are blanked so it can't
    # end the escape sequence early.
    _vormux_preexec() {
      _vormux_running=1
      builtin printf '\e]133;C;cmdline=%s\a' "${1//[[:cntrl:]]/ }"
    }

    builtin autoload -Uz add-zsh-hook
    add-zsh-hook precmd _vormux_precmd
    add-zsh-hook preexec _vormux_preexec
  fi
}
