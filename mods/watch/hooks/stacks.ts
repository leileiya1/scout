// Stack traces other than Python's, as real services print them: Node.js, Java (and the JVM's other languages) and Go.
// Each prints the innermost frame first, so the first frame in the service's own code is where it broke. Only the error's
// class name, a file path and a line number are kept; the message never is.

const FILE = /^[A-Za-z0-9_][A-Za-z0-9_./$-]{0,200}$/

// --- Node.js: "TypeError: …", often after words of the one who logs it, and a message of any number of lines ---
const NODE_HEAD = /(?:^|[\s:\]])((?:[A-Z][\w$]*)?Error|[A-Z][\w$]*Exception)(?: \[\w+\])?(?::|$)/
const NODE_FRAME = /^\s+at (?:async )?(?:.*? \()?(?:file:\/\/)?(\/[^():\s]+):(\d{1,7}):\d+\)?(?: \{)?$/
// Any frame, also one with no file: "at JSON.parse (<anonymous>)", "at node:internal/…".
const NODE_ANY = /^\s+at \S/
const MESSAGE_LINES = 30

// --- Java: the last cause with a frame of the service's own is the root of it ---
const JAVA_HEAD = /^(?:Exception in thread "[^"]{0,100}" )?(?:[a-z][\w$]*\.)+([A-Z][\w$]*(?:Exception|Error))(?::|$)/
const JAVA_CAUSE = /^Caused by: (?:[\w$]+\.)*([A-Z][\w$]*)(?::|$)/
// A module or class loader may stand before the class (java.base/, app//), and Spring adds the jar after it.
const JAVA_FRAME = /^\s+at (?:[\w.$-]*\/\/?)?((?:[\w$]+\.)+)[\w$<>]+\(([\w$]+\.(?:java|kt|scala|groovy)):(\d{1,7})\)(?: ~?\[.*\])?$/
const JAVA_MORE = /^\s+(?:\.\.\. \d+ |at |Suppressed: )/
const JAVA_LIBRARY = /^(java|javax|jakarta|jdk|sun|com\.sun|kotlin|kotlinx|scala|groovy|org\.springframework|org\.apache|io\.netty|reactor|org\.hibernate|com\.fasterxml|ch\.qos|org\.slf4j|io\.micrometer|org\.junit|okhttp3|com\.zaxxer|org\.eclipse|io\.undertow|feign|com\.google|io\.grpc|org\.postgresql|com\.mysql)\./

// --- Go: a line for the function, then one for its place. A recovered panic (net/http and every middleware do) has the
// frames of who caught it first, then "panic(", then where it broke ---
const GO_PANIC = /^(panic|fatal error): |http: panic serving \S+: /
const GO_TRACE = /goroutine \d+ (?:gp=\S+ m=\S+ (?:mp=\S+ )?)?\[running[^\]]*\]:$/
const GO_FUNC = /^((?:[\w.~%@-]+\/)*[\w~%@-]+)\.[^\s(]*.*\)$/
const GO_FRAME = /^\s+(\/?[^\s:]+\.go):(\d{1,7})(?: \+0x[0-9a-f]+)?$/
const GO_MORE = /^$|^goroutine \d+ |^created by |^\[(?:signal|originating|recovered)|^\s+panic: /
const GO_STD = new Set('archive bufio bytes cmp compress container context crypto database debug embed encoding errors expvar flag fmt go hash html image index internal io iter log maps math mime net os path plugin reflect regexp runtime slices sort strconv strings structs sync syscall testing text time unicode unique unsafe vendor weak'.split(' '))

const isVendor = (path: string) => /(^|\/)(node_modules|vendor|pkg\/mod)\//.test(path)
const isFile = (path: string) => FILE.test(path) && !path.split('/').includes('..') && !isVendor(path)

export type Broke = Readonly<{ error: string; file: string; line: number }>

export function createStacks(root: string) {
  let lang: 'node' | 'java' | 'go' | null = null
  let error = ''
  let isReported = false
  // Node: lines since the error was named, while no frame has come.
  let waited: number | null = null
  // Java: the place so far, until the trace is over; and whether this part of it is beside the matter.
  let held: Broke | null = null
  let isAside = false
  // Go: the package of the function just named, and whether the frames so far are only of who caught the panic.
  let pkg = ''
  let isCatcher = false
  // Whether a line came since the last beat.
  let isFresh = false

  const inside = (path: string) => (path.startsWith(root + '/') ? path.slice(root.length + 1) : '')
  const once = (file: string, line: string): Broke | null => {
    if (isReported || !isFile(file)) return null
    isReported = true
    return { error, file, line: Number(line) }
  }
  const close = (): Broke | null => {
    const last = held
    lang = held = null
    return last
  }

  // Whether the line belongs to the open trace, and what it gives.
  function within(text: string): Broke | null | false {
    if (lang === 'node') {
      const frame = NODE_FRAME.exec(text)
      if (frame || NODE_ANY.test(text)) {
        waited = null
        return frame && once(inside(frame[1]!), frame[2]!)
      }
      return false
    }
    if (lang === 'java') {
      const cause = JAVA_CAUSE.exec(text)
      if (cause) {
        error = cause[1]!
        isReported = isAside = false
        return null
      }
      if (/^\s+Suppressed: /.test(text)) isAside = true
      const frame = !isAside && JAVA_FRAME.exec(text)
      if (frame && !JAVA_LIBRARY.test(frame[1]!)) held = once([...frame[1]!.split('.').filter(Boolean).slice(0, -1), frame[2]!].join('/'), frame[3]!) ?? held
      return JAVA_MORE.test(text) ? null : false
    }
    const frame = GO_FRAME.exec(text)
    if (frame) {
      const path = frame[1]!
      const isOwn = pkg !== '' && !GO_STD.has(pkg.split('/')[0]!) && !isCatcher
      // Where it was built is seldom where it runs, and may be left out altogether: the rest is found in the repository.
      return isOwn ? once(inside(path) || path.replace(/^\//, ''), frame[2]!) : null
    }
    if (GO_MORE.test(text)) {
      pkg = ''
      return null
    }
    if (/^panic\(/.test(text)) {
      isCatcher = false
      pkg = ''
      return null
    }
    const called = GO_FUNC.exec(text)
    pkg = called?.[1] ?? ''
    return called ? null : false
  }

  function begin(text: string): boolean {
    const isRuntime = text.includes('runtime error')
    const java = JAVA_HEAD.exec(text)
    const panic = GO_PANIC.exec(text)
    const isTrace = GO_TRACE.test(text)
    const node = NODE_HEAD.exec(text)
    if (java) [lang, error] = ['java', java[1]!]
    else if (panic || isTrace) {
      ;[lang, error] = ['go', isRuntime ? 'runtime.Error' : panic?.[1] === 'fatal error' ? 'fatal' : 'panic']
      // Caught by somebody, unless the runtime itself says so as its last words.
      isCatcher = !panic?.[1] || text.includes('[recovered')
    } else if (node) [lang, error, waited] = ['node', node[1]!, 0]
    else return false
    isReported = isAside = false
    held = null
    pkg = ''
    return true
  }

  return {
    // While open, the reading position waits, so a trace cut by a disconnect is read again.
    isOpen: () => lang !== null,
    read(text: string): Broke | null {
      isFresh = true
      if (lang === 'node' && waited !== null && !NODE_ANY.test(text)) {
        // Only a name so far, or its message: another beginning takes its place.
        if (!begin(text) && ++waited > MESSAGE_LINES) lang = null
        return null
      }
      const got = lang ? within(text) : false
      if (got !== false) return got
      const last = close()
      begin(text)
      return last
    },
    // Nothing more comes of it: the container stopped, or a whole beat passed without a line.
    end: close,
    beat(): Broke | null {
      const isIdle = !isFresh
      isFresh = false
      return isIdle && lang ? close() : null
    },
  }
}
