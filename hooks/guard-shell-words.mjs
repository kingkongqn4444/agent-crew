// Read shell text into simple commands, the way bash splits it, without running anything.
// Known variables are filled in, so `F=.env; cat "$F"` reads as `cat .env`. What only the real shell can
// know becomes UNKNOWN. A word with several possible values (a loop variable) becomes several words.
export const UNKNOWN = '\0';
const MAX_DEPTH = 40, MAX_VALUES = 64;
const RESERVED = new Set(['if', 'then', 'elif', 'else', 'fi', 'while', 'until', 'do', 'done', '{', '}', '!']);
const DECLARE = new Set(['export', 'local', 'declare', 'readonly', 'typeset']);
const ASSIGN = /^(\w+)\+?=/;

/**
 * Call run({ words, redirects: [{ op, target }], stdin, upstream }, state) for each simple command, in order.
 * state is a ShellState; run may change it. With opts.data the text is a heredoc body: only $(...) runs, its values come back.
 */
export function readShell(text, startState, run, depth = 0, opts = {}) {
  if (depth > MAX_DEPTH) throw new Error('commands nested too deep');
  let i = 0, level = depth, ticks = false, state = startState, heredocs = null;

  /** Read a list with its own copy of the state, up to `close`; returns what it prints. */
  function nested(close) {
    if (++level > MAX_DEPTH) throw new Error('commands nested too deep');
    const outer = [state, ticks];
    [state, ticks] = [state.copy(), close === '`'];
    const value = state.printed(list(close));
    [state, ticks] = outer;
    level--;
    return value;
  }

  /** Move past the bracket pair that opens next. */
  function skipPair(left, right) {
    let open = 0;
    do open += (text[i] === left) - (text[i] === right); while (++i < text.length && (open || text[i - 1] !== right));
  }

  /** At a `$`: the possible values of the expansion. */
  function dollar() {
    const rest = text.slice(i, i + 200);
    if (rest.startsWith('$((')) { i++; skipPair('(', ')'); return [UNKNOWN]; }
    if (rest.startsWith('$(')) { i += 2; return [nested(')')]; }
    if (rest.startsWith('${')) {
      const from = i + 2;
      skipPair('{', '}');
      const [, name, op = '', more] = text.slice(from, i - 1).match(/^(\w+|[@*])(\[[@*]\]|:?[-=?])?([^]*)$/) ?? [];
      if (!name || (more && !/[-=?]$/.test(op))) return [UNKNOWN];
      if (!/[-=]$/.test(op) || state.isSet(name)) return state.lookup(name);
      const fallback = more.replace(/^(["'])([^]*)\1$/, '$2').replace(/^~(?=\/|$)/, '$HOME');
      const values = readShell(fallback, state.copy(), run, level + 1, { data: true });
      return op.endsWith('=') ? state.vars.set(name, values).get(name) : values;
    }
    const name = rest.match(/^\$(\d|\w+|[?$!#@*-])/)?.[1];
    i += name ? name.length + 1 : 1;
    return name ? state.lookup(name) : ['$'];
  }

  /** The values of double-quoted text, up to `end` (or to the end of the text). */
  function quoted(end) {
    let values = [''];
    const add = (more) => { values = join(values, more); };
    while (i < text.length) {
      const c = text[i];
      if (c === end) { i++; break; }
      if (c === '\\' && /[$`"\\\n]/.test(text[i + 1] ?? '')) { add([text[i + 1] === '\n' ? '' : text[i + 1]]); i += 2; }
      else if (c === '$') add(dollar());
      else if (c === '`') { i++; add([nested('`')]); }
      else { add([c]); i++; }
    }
    return values;
  }

  /** One word: all its possible values. */
  function word() {
    const start = i;
    let values = [''], plain = true;
    const add = (more) => { values = join(values, more); };
    while (i < text.length) {
      const c = text[i];
      if (/[ \t\r\n;&|<>()]/.test(c) || (c === '`' && ticks)) break;
      if (/[\\'"`$]/.test(c)) plain = false;
      if (c === '\\') { if (text[i + 1] !== '\n') add([text[i + 1] ?? '']); i += 2; }
      else if (c === "'") { const end = until("'", i + 1); add([text.slice(i + 1, end)]); i = end + 1; }
      else if (c === '"') { i++; add(quoted('"')); }
      else if (c === '$' && text[i + 1] === '"') i++;
      else if (c === '$' && text[i + 1] === "'") {
        const [all, body] = text.slice(i).match(/^\$'((?:\\[^]|[^\\'])*)'?/);
        add([body.replace(/\\n/g, '\n').replace(/\\([^])/g, '$1')]);
        i += all.length;
      } else if (c === '$') add(dollar());
      else if (c === '`') { i++; add([nested('`')]); }
      else if (c === '~' && i === start && /^~(?=[/\s;&|<>()]|$)/.test(text.slice(i, i + 2))) { add(state.lookup('HOME')); i++; }
      else { add([c]); i++; }
    }
    return { values, plain, assign: values[0]?.match(ASSIGN)?.[1] };
  }
  const until = (what, from) => { const at = text.indexOf(what, from); return at < 0 ? text.length : at; };
  const blanks = () => { while (/[ \t\r]/.test(text[i] ?? '') || (text[i] === '\\' && text[i + 1] === '\n')) i += text[i] === '\\' ? 2 : 1; };

  /** The body of a heredoc starts on the next line, after the bodies of earlier ones on this line. */
  function heredoc(dash) {
    blanks();
    const { values: [mark], plain } = word();
    const newline = heredocs?.newline ?? until('\n', i);
    let at = heredocs?.end ?? newline + 1;
    const lines = [];
    while (at < text.length) {
      const end = until('\n', at);
      const line = text.slice(at, end).replace(dash ? /^\t+/ : '', '');
      at = end + 1;
      if (line === mark) break;
      lines.push(line);
    }
    heredocs = { newline, end: at };
    const body = lines.join('\n');
    return plain ? readShell(body, state.copy(), run, level + 1, { data: true }).join('\n') : body;
  }

  function redirect(cmd) {
    const op = text.slice(i).match(/^(&>>?|<<<|<<-?|[<>]\(|[<>]&|>>|>\||<>|[<>])/)[0];
    i += op.length;
    if (op.endsWith('(')) { nested(')'); cmd.words.push('/dev/fd'); return; }
    if (op === '<<' || op === '<<-') { cmd.stdin = heredoc(op === '<<-'); return; }
    blanks();
    const { values } = word();
    if (op === '<<<') cmd.stdin = values.join('\n');
    else if (!(op.endsWith('&') && /^(\d+|-|)$/.test(values[0]))) values.forEach((target) => cmd.redirects.push({ op, target }));
  }

  /** Past the opening bracket of a function's body: keep its text for the calls, judge nothing yet. */
  function define(name, close) {
    const from = i, outer = [state, run];
    [state, run] = [state.copy(), () => {}];
    list(close);
    [state, run] = outer;
    state.funcs.set(name, text.slice(from, i - 1));
  }

  /** Read commands up to `close`; returns the last one. */
  function list(close) {
    let cmd = { words: [], redirects: [] }, last = null, upstream = null;
    const end = (pipe = false) => {
      while (RESERVED.has(cmd.words[0])) cmd.words.shift();
      const [first, name, , ...values] = cmd.words; // for name in values
      if (first === 'for' || first === 'select') state.vars.set(name, values.length ? values : [UNKNOWN]);
      else if (first !== 'case' && first !== 'function' && (cmd.words.length || cmd.redirects.length)) {
        last = { ...cmd, upstream };
        run(last, state, level);
      }
      [upstream, cmd] = [pipe ? last : null, { words: [], redirects: [] }];
    };
    while (i < text.length) {
      blanks();
      const c = text[i], two = text.slice(i, i + 2);
      const atStart = cmd.words.every((w) => RESERVED.has(w));
      const inTest = cmd.words[0] === '[[' && !cmd.words.includes(']]');
      if (c === undefined) break;
      if (c === '\n') {
        end();
        if (heredocs?.newline === i++) { i = heredocs.end; heredocs = null; }
      } else if (c === '#') i = until('\n', i);
      else if (c === close && (c !== '}' || atStart)) { end(); i++; return last; }
      else if (inTest && /[&|<>()]/.test(c)) i++;
      else if (two === '&>' || c === '<' || c === '>') redirect(cmd);
      else if (c === '(') {
        const opening = text.slice(i, i + 200).match(/^\([ \t]*\)\s*([{(])/);
        const name = cmd.words.filter((w) => w !== 'function' && !RESERVED.has(w));
        if (opening && name.length === 1) { i += opening[0].length; define(name[0], opening[1] === '{' ? '}' : ')'); cmd.words = []; }
        else { end(); i++; nested(')'); }
      }
      else if (/[;&|)]/.test(c)) { end(c === '|' && two !== '||'); i += /^(&&|\|\||\|&)$/.test(two) ? 2 : 1; }
      else {
        const from = i, w = word();
        if (i === from) i++; // a stray bracket or backtick: never stand still
        else if (w.plain && w.values[0] === '{' && cmd.words[0] === 'function') { define(cmd.words[1], '}'); cmd.words = []; }
        else if (w.plain && w.values[0] === '{' && atStart) { cmd.words = []; last = list('}'); }
        else if (w.assign && text[i] === '(') { // name=(a b c)
          const items = [];
          for (let from = i++; i < text.length && text[i] !== ')'; from = i) {
            items.push(...word().values.filter(Boolean));
            if (i === from) i++; // a space or a stray operator
          }
          i++;
          state.vars.set(w.assign, items);
        } else if (w.assign && (atStart || DECLARE.has(cmd.words[0]))) {
          state.vars.set(w.assign, w.values.map((v) => v.replace(ASSIGN, '')));
        } else if (!(w.plain && /^\d+$/.test(w.values[0]) && /[<>]/.test(text[i] ?? ''))) cmd.words.push(...w.values);
      }
    }
    end();
    return last;
  }

  return opts.data ? quoted(null) : list(null);
}

/** Every pairing of two lists of values, up to a limit. */
function join(values, more) {
  if (more.length === 1) return values.map((v) => v + more[0]);
  if (values.length * more.length > MAX_VALUES) return values.map((v) => v + UNKNOWN);
  return values.flatMap((v) => more.map((m) => v + m));
}
