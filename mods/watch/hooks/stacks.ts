// Stack traces other than Python's: Node.js, Java (and the JVM's other languages) and Go. Each prints the innermost
// frame first, so the first frame in the service's own code is where it broke, and is reported as soon as it is read.
// Only the error's class name, a file path and a line number are kept; the message never is.

const FILE = /^[A-Za-z0-9_][A-Za-z0-9_./$-]{0,200}$/

// Header lines: the error's name.
const NODE_HEAD = /^(?:Uncaught )?((?:[A-Z][\w$]*)?Error|[A-Z][\w$]*Exception)(?::|$)/
const JAVA_HEAD = /^(?:Exception in thread "[^"]{0,100}" )?((?:[a-z][\w$]*\.)+([A-Z][\w$]*(?:Exception|Error)))(?::|$)/
const GO_HEAD = /^(panic|fatal error): (runtime error)?/

// Frames.
const NODE_FRAME = /^\s+at (?:async )?(?:.*? \()?(?:file:\/\/)?(\/[^():\s]+):(\d{1,7}):\d+\)?$/
// A module or class loader may stand before the class (java.base/, app//), and Spring adds the jar after it.
const JAVA_FRAME = /^\s+at (?:[\w.$-]*\/\/?)?((?:[\w$]+\.)+)[\w$<>]+\(([\w$]+\.(?:java|kt|scala|groovy)):(\d{1,7})\)(?: ~?\[.*\])?$/
const GO_FRAME = /^\s+(\/[^\s:]+\.go):(\d{1,7})(?: \+0x[0-9a-f]+)?$/

// Lines that belong to a trace without being frames.
const JAVA_MORE = /^\s+\.\.\. \d+ (?:more|common frames omitted)$|^(?:Caused by|\s*Suppressed): |^\s+at .*\((?:Native Method|Unknown Source)\)/
const GO_MORE = /^$|^goroutine \d+ \[|^[\w./*()\[\]{}-]+\(.*\)$|^created by /

// Library code, not the service's.
const JAVA_LIBRARY = /^(java|javax|jdk|sun|com\.sun|kotlin|kotlinx|scala|groovy|org\.springframework|org\.apache|io\.netty|reactor|org\.hibernate|com\.fasterxml|ch\.qos|org\.slf4j|io\.micrometer|org\.junit|okhttp3|com\.zaxxer|org\.eclipse|io\.undertow|feign|com\.google|io\.grpc|org\.postgresql|com\.mysql)\./
const isVendor = (path: string) => /(^|\/)(node_modules|vendor|go\/pkg\/mod)\//.test(path) || path.startsWith('/usr/local/go/') || path.startsWith('/usr/lib/go')

export type Broke = Readonly<{ error: string; file: string; line: number }>
type Lang = 'node' | 'java' | 'go'

export function createStacks(root: string) {
  let lang: Lang | null = null
  let error = ''
  let isReported = false
  const inside = (path: string) => {
    const file = path.startsWith(root + '/') ? path.slice(root.length + 1) : ''
    return FILE.test(file) && !file.split('/').includes('..') && !isVendor(path) ? file : ''
  }
  // What a frame says, if it is the service's own and nothing of this trace was reported yet.
  const own = (text: string): Broke | null | 'frame' => {
    if (lang === 'node') {
      const m = NODE_FRAME.exec(text)
      const file = m && inside(m[1]!)
      return !m ? null : file ? { error, file, line: Number(m[2]) } : 'frame'
    }
    if (lang === 'java') {
      const m = JAVA_FRAME.exec(text)
      if (!m) return null
      const pkg = m[1]!.split('.').filter(Boolean).slice(0, -1)
      const file = [...pkg, m[2]!].join('/')
      return JAVA_LIBRARY.test(m[1]!) || !FILE.test(file) ? 'frame' : { error, file, line: Number(m[3]) }
    }
    const m = GO_FRAME.exec(text)
    const file = m && inside(m[1]!)
    return !m ? null : file ? { error, file, line: Number(m[2]) } : 'frame'
  }
  const more = (text: string) => (lang === 'java' ? JAVA_MORE : lang === 'go' ? GO_MORE : /^$/).test(text)

  return {
    // While open, the reading position waits, so a trace cut by a disconnect is read again.
    isOpen: () => lang !== null,
    read(text: string): Broke | null {
      if (lang) {
        const frame = own(text)
        if (frame || more(text)) {
          if (!frame || frame === 'frame' || isReported) return null
          isReported = true
          return frame
        }
        lang = null
      }
      const java = JAVA_HEAD.exec(text)
      const node = !java && NODE_HEAD.exec(text)
      const go = !java && !node && GO_HEAD.exec(text)
      if (java) [lang, error] = ['java', java[2]!]
      else if (node) [lang, error] = ['node', node[1]!]
      else if (go) [lang, error] = ['go', go[2] ? 'runtime.Error' : go[1] === 'panic' ? 'panic' : 'fatal']
      isReported = false
      return null
    },
  }
}
