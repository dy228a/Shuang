#!/usr/bin/env node

const fs = require('fs')
const os = require('os')
const path = require('path')
const readline = require('readline')
const vm = require('vm')

const root = path.resolve(__dirname, '..')
const context = vm.createContext({ console })
vm.runInContext('var Shuang = { resource: { dict: {}, dictHant: {}, bopomofo: {}, schemeList: {}, scheme: {}, keyboardLayoutList: {}, keyboardLayout: {}, emoji: { right: "✓", wrong: "✗" } }, core: { model: {}, current: {}, order: { shengIndex: 0, yunIndex: 0 }, history: [], keyboardLayout: {} }, app: { setting: { config: {} }, modeList: {}, action: {} } };', context)

function load(relativePath) {
  vm.runInContext(fs.readFileSync(path.join(root, relativePath), 'utf8'), context, { filename: relativePath })
}

load('src/dict.js')
load('src/dict-hant.js')
load('src/bopomofo.js')
load('src/scheme-list.js')
load('src/mode-list.js')
load('src/keyboard-layout-list.js')
load('src/core.js')
const S = context.Shuang

const aliases = Object.fromEntries(Object.entries(S.resource.schemeList).map(([id, name]) => [name.replace(/[*]/g, ''), id]))
const modeNames = Object.fromEntries(Object.entries(S.app.modeList).map(([id, mode]) => [mode.name, id]))
const statsFile = path.join(os.homedir(), '.shuang-stats.json')

function help() {
  console.log(`双拼练习 CLI\n\n用法：shuang [选项]\n\n选项：\n  -s, --scheme <方案>       双拼方案，默认自然码\n  -m, --mode <模式>         all-random、all-order、hard-random、hard-random-without-pinyin、smart\n  -n, --count <数量>        练习题数，默认不限\n      --input-mode <模式>   enter 或 auto，默认 enter\n      --stats               查看当前方案的耗时统计\n      --no-pinyin           使用无拼音模式的简写\n  -h, --help                显示帮助\n\n练习中输入双拼编码并回车，auto 模式输入两个字母后自动判题，输入 ? 查看答案，按 Esc 跳过当前题，enter 模式输入 q 退出，auto 模式按 Ctrl-C 退出。`)
}

function parseArgs(args) {
  const options = { scheme: 'ziranma', mode: 'all-random', count: Infinity, inputMode: 'enter', stats: false }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '-h' || arg === '--help') return { help: true }
    if (arg === '--no-pinyin') { options.mode = 'hard-random-without-pinyin'; continue }
    if (arg === '--stats' || arg === '--show-stats') { options.stats = true; continue }
    const [key, inline] = arg.split('=', 2)
    const value = inline || args[++i]
    if (key === '-s' || key === '--scheme') options.scheme = value
    else if (key === '-m' || key === '--mode') options.mode = value
    else if (key === '-n' || key === '--count') options.count = Number(value)
    else if (key === '--input-mode') options.inputMode = value
    else throw new Error(`未知参数：${arg}`)
  }
  if (aliases[options.scheme]) options.scheme = aliases[options.scheme]
  if (!S.resource.schemeList[options.scheme]) throw new Error(`未知方案：${options.scheme}`)
  if (modeNames[options.mode]) options.mode = modeNames[options.mode]
  if (options.mode !== 'smart' && !S.app.modeList[options.mode]) throw new Error(`未知模式：${options.mode}`)
  if (!['enter', 'auto'].includes(options.inputMode)) throw new Error(`未知输入模式：${options.inputMode}`)
  if (!Number.isFinite(options.count) && options.count !== Infinity || options.count < 1) throw new Error('题数必须是正整数')
  return options
}

function readStats(scheme) {
  try {
    const allStats = JSON.parse(fs.readFileSync(statsFile, 'utf8'))
    const stats = allStats[scheme]
    if (stats && stats.first && stats.second && stats.pair) return stats
  } catch (error) {
    if (error.code !== 'ENOENT' && error.name !== 'SyntaxError') throw error
  }
  return { first: Object.create(null), second: Object.create(null), pair: Object.create(null) }
}

function writeStats(scheme, stats) {
  let allStats = {}
  try { allStats = JSON.parse(fs.readFileSync(statsFile, 'utf8')) } catch (error) {
    if (error.code !== 'ENOENT' && error.name !== 'SyntaxError') throw error
  }
  allStats[scheme] = stats
  fs.writeFileSync(statsFile, JSON.stringify(allStats, null, 2) + '\n')
}

function formatEntry(entry) {
  return entry ? `${entry.key} (${entry.value.toFixed(2)} 秒)` : '暂无记录'
}

function showStats(scheme) {
  const stats = readStats(scheme)
  const best = table => Object.entries(table).map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value)
  const first = best(stats.first)
  const second = best(stats.second)
  const pair = best(stats.pair)
  const candidates = []
  for (const sheng of S.resource.dict.list) {
    for (const yun of S.resource.dict[sheng].list) {
      const question = new S.core.model(sheng, yun)
      question.beforeJudge()
      for (const code of question.scheme) {
        const value = (stats.first[code[0]] || 0) + (stats.second[code[1]] || 0) + (stats.pair[code] || 0)
        if (value > 0) candidates.push({ key: code, value })
      }
    }
  }
  candidates.sort((a, b) => b.value - a.value)
  console.log(`耗时统计 · ${S.resource.schemeList[scheme]}\n`)
  console.log(`第一个字母最长：${formatEntry(first[0])}`)
  console.log(`第一个字母最短：${formatEntry(first[first.length - 1])}`)
  console.log(`第二个字母最长：${formatEntry(second[0])}`)
  console.log(`第二个字母最短：${formatEntry(second[second.length - 1])}`)
  console.log(`组合耗时最长：${formatEntry(pair[0])}`)
  console.log(`组合耗时最短：${formatEntry(pair[pair.length - 1])}`)
  console.log(`综合组合最长：${formatEntry(candidates[0])}`)
  console.log(`综合组合最短：${formatEntry(candidates[candidates.length - 1])}`)
}

function chooseQuestion(mode, adaptive) {
  if (adaptive) return adaptive.pick()
  if (mode === 'all-order') return S.core.model.getByOrder()
  if (mode === 'hard-random' || mode === 'hard-random-without-pinyin') return S.core.model.getHardRandom()
  return S.core.model.getRandom()
}

function createAdaptivePicker(scheme) {
  const stats = readStats(scheme)
  const { first, second, pair } = stats
  const candidates = []
  for (const sheng of S.resource.dict.list) {
    for (const yun of S.resource.dict[sheng].list) candidates.push(new S.core.model(sheng, yun))
  }
  const average = (table, key, seconds) => {
    table[key] = table[key] === undefined ? seconds : table[key] * 0.8 + seconds * 0.2
  }
  const codeFor = question => {
    question.beforeJudge()
    return [...question.scheme][0]
  }
  return {
    pick() {
      const weighted = candidates.map(question => {
        const code = codeFor(question)
        const weight = (first[code[0]] || 1) + (second[code[1]] || 1) + (pair[code] || 1)
        return { question, weight }
      })
      let target = Math.random() * weighted.reduce((sum, item) => sum + item.weight, 0)
      for (const item of weighted) {
        target -= item.weight
        if (target <= 0) return item.question
      }
      return weighted[weighted.length - 1].question
    },
    update(question, seconds) {
      if (seconds > 60) return false
      const code = codeFor(question)
      average(first, code[0], seconds)
      average(second, code[1], seconds)
      average(pair, code, seconds)
      writeStats(scheme, stats)
      return true
    }
  }
}

function clearInputLine(rl) {
  rl.write(null, { ctrl: true, name: 'u' })
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) return help()
  load(`src/scheme/${options.scheme}.js`)
  S.app.setting.config = { scheme: options.scheme, mode: options.mode, bopomofo: 'false' }
  if (options.stats) return showStats(options.scheme)
  const adaptive = options.mode === 'smart' ? createAdaptivePicker(options.scheme) : null
  S.core.current = chooseQuestion(options.mode, adaptive)
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  let completed = 0
  const modeName = options.mode === 'smart' ? '智能出题' : S.app.modeList[options.mode].name
  console.log(`双拼练习 · ${S.resource.schemeList[options.scheme]} · ${modeName}`)
  console.log(options.inputMode === 'auto'
    ? '输入两个字母自动判题，? 查看答案，按 Esc 跳过当前题，Ctrl-C 退出。\n'
    : '输入双拼编码并回车，? 查看答案，按 Esc 跳过当前题，q 退出。\n')
  let startedAt = 0
  let penaltySeconds = 0
  const ask = (resetTimer = true) => {
    const current = S.core.current
    const prompt = options.mode === 'hard-random-without-pinyin' ? `${current.dict} › ` : `${current.view.sheng}${current.view.yun} ${current.dict} › `
    rl.setPrompt(prompt)
    rl.prompt()
    if (resetTimer) {
      startedAt = Date.now()
      penaltySeconds = 0
    }
  }
  const handleAnswer = answer => {
      const current = S.core.current
      const input = answer.trim()
      if (input.toLowerCase() === 'q') return rl.close()
      current.beforeJudge()
      if (input === '?') {
        console.log(`答案：${[...current.scheme].join(' / ')}`)
        return ask(false)
      }
      const ok = input.length === 2 && current.judge(input[0], input[1])
      let resetTimer = false
      if (ok) {
        if (adaptive) adaptive.update(current, (Date.now() - startedAt) / 1000 + penaltySeconds)
        completed++
        console.log('✓ 正确\n')
        if (completed >= options.count) { console.log(`完成 ${completed} 题。`); return rl.close() }
        S.core.current = chooseQuestion(options.mode, adaptive)
        resetTimer = true
      } else {
        penaltySeconds += 5
        console.log(`✗ 错误，输入 ? 查看答案（额外计时 ${penaltySeconds} 秒）\n`)
      }
      ask(resetTimer)
  }
  rl.on('line', handleAnswer)
  if (process.stdin.isTTY) {
    readline.emitKeypressEvents(process.stdin, rl)
    let inputBuffer = ''
    if (options.inputMode === 'auto') process.stdin.setRawMode(true)
    process.stdin.on('keypress', (_key, info) => {
      if (options.inputMode === 'auto') {
        if (info.name === 'escape') {
          inputBuffer = ''
          S.core.current = chooseQuestion(options.mode, adaptive)
          clearInputLine(rl)
          console.log('\n已跳过，重新出题。')
          return ask()
        }
        if (info.name === 'backspace') {
          if (inputBuffer) {
            inputBuffer = inputBuffer.slice(0, -1)
          }
          return
        }
        if (info.name === 'return') return
        const character = info.sequence || ''
        if (character === '?') {
          inputBuffer = ''
          return handleAnswer('?')
        }
        if (/^[a-z;]$/i.test(character) && inputBuffer.length < 2) {
          inputBuffer += character
          if (inputBuffer.length === 2) {
            const answer = inputBuffer
            inputBuffer = ''
            clearInputLine(rl)
            process.stdout.write('\n')
            handleAnswer(answer)
          }
        }
        return
      }
      if (info && info.name === 'escape') {
        S.core.current = chooseQuestion(options.mode, adaptive)
        clearInputLine(rl)
        console.log('\n已跳过，重新出题。')
        ask()
      }
    })
  }
  rl.on('close', () => {
    if (process.stdin.isTTY && options.inputMode === 'auto') process.stdin.setRawMode(false)
    process.stdout.write('\n再见！\n')
  })
  ask()
}

try { main().catch(error => { console.error(`错误：${error.message}`); process.exitCode = 1 }) } catch (error) { console.error(`错误：${error.message}`); process.exitCode = 1 }
