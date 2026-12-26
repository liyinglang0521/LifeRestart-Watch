const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const resources = path.join(__dirname, 'src/resources')
const scripts = path.join(__dirname, 'src/common/scripts')
const index = JSON.parse(fs.readFileSync(path.join(resources, 'age-index.txt')))
const reads = []
const file = { readText(options) {
  reads.push(options.uri)
  const name = options.uri.slice('/resources/'.length)
  const p = path.join(resources, name)
  if (!fs.existsSync(p)) return options.fail('missing', 1)
  options.success({text: fs.readFileSync(p, 'utf8')})
} }
const moduleStub = {exports: {}}
new Function('require', 'module', fs.readFileSync(path.join(scripts, 'loader.js'), 'utf8'))(name => {
  assert.equal(name, '@system.file')
  return file
}, moduleStub)
const loader = moduleStub.exports
const repoFactory = require(path.join(scripts, 'repo.js'))
const game = require(path.join(scripts, 'game.js'))
const get = name => JSON.parse(fs.readFileSync(path.join(resources, name + '.txt')))
const pools = Object.values(index.a).reduce((out, id) => {
  out[id] = get('age-pools/' + id)
  return out
}, [])
const oldAges = {a: index.a, maxAge: index.maxAge, p: pools}
if (process.argv[2]) {
  const original = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
  assert.deepEqual(oldAges.a, original.a)
  assert.deepEqual(oldAges.p, original.p)
}
const old = repoFactory.createRepo({ages: oldAges})
const fresh = repoFactory.createRepo({})
for (let age = 0; age <= 501; age++) {
  const n = reads.length
  loader.loadYearPool(index, age, (pool, error) => {
    assert.equal(error, null)
    assert.equal(pool, old.poolString(age))
    assert.equal(fresh.pickFromPool(age, () => true, () => 0.65, pool), old.pickFromPool(age, () => true, () => 0.65))
  })
  assert.equal(reads.length, n + 1, 'one read per age, including repeated pools')
}
assert.ok(reads.every(uri => /^\/resources\/age-pools\/\d+\.txt$/.test(uri)))
assert.equal(loader.isLoaded(['age-pools/0']), false)
assert.equal(fs.existsSync(path.join(resources, 'ages.txt')), false)

// Compare full game advancement with identical RNG and the real event/achievement data.
const data = {events: get('events'), talents: get('talents'), achievements: get('achievements')}
const oldRepo = repoFactory.createRepo(Object.assign({ages: oldAges}, data))
const newRepo = repoFactory.createRepo(data)
const profile = {times: 0, talents: [], events: [], achievements: []}
const alloc = {charm: 5, intelligence: 5, strength: 5, money: 5, spirit: 5}
let state = game.startGame(oldRepo, profile, alloc, []).state
state.life = 1000
let checked = 0
function seedRng() {
  let n = 11
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296)
}
const random = Math.random
try {
  for (let i = 0; i < 20; i++) {
    const age = state.props.current.age
    Math.random = seedRng()
    const a = game.nextYear(oldRepo, state, profile, age)
    Math.random = seedRng()
    const b = game.nextYear(newRepo, state, profile, age, old.poolString(age + 1))
    assert.deepEqual(b, a)
    state = a.state
    checked++
  }
} finally { Math.random = random }

// Use the actual page script with a delayed read to exercise the progression lock.
const ux = fs.readFileSync(path.join(__dirname, 'src/pages/life/life.ux'), 'utf8')
const code = ux.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/^import .*$/gm, '').replace('export default', 'return')
let pending, requests = 0, rendered = 0, logged = 0
const page = new Function('loader', 'diag', code)({
  loadYearPool(_, age, callback) { assert.equal(age, 41); requests++; pending = callback },
  describeError() { return 'I/O error' }
}, { record() { logged++ } })
Object.assign(page, page.private, {ready: true, state: {props: {current: {age: 40}}}, renderYear(pool) { assert.equal(pool, 'abc'); rendered++ }})
page.step(); page.step(); assert.equal(requests, 1)
pending(null, {}); assert.equal(logged, 1); assert.equal(rendered, 0)
page.step(); assert.equal(requests, 2)
pending('abc'); assert.equal(rendered, 1); assert.equal(page._readingYear, false)
page.step(); page.onDestroy(); pending('abc'); assert.equal(rendered, 1)
console.log(`502 ages checked, ${checked} full simulation steps match, read lock and retry passed`)
