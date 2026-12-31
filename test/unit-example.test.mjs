import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { pathToFileURL } from 'url'
import _ from 'lodash-es'
import assert from 'assert/strict'


//公開之範例(README之Example與用法、src之JSDoc、g.mjs)照抄即可執行, 且寫法合於文件所要求者(sgud/rule R-EX-01):
//  輸出與範例內註解所列者相同; funDownload寫入前清空fdDwAttime; 不給funGetCurrent, 次輪依fdDwCurrent之數據檔判為無差異; 建構被拒時得到原錯誤
//  各案把範例原文取出, 只改本套件之匯入路徑, 於各自之空資料夾以子行程執行
describe('example', function() {

    let fdRoot = path.resolve('./test/_tmp/example')

    //rmTmp, 曾作子行程工作目錄之資料夾, 子行程剛結束時可能一時刪不掉, 故給重試
    let rmTmp = (fd) => {
        fs.rmSync(fd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }

    after(function() {
        rmTmp(fdRoot)
    })

    let read = (fp) => fs.readFileSync(path.resolve(fp), 'utf8').replaceAll('\r\n', '\n')

    //between, 取s內head之後至tail之前之文字
    let between = (s, head, tail) => {
        let i = s.indexOf(head)
        assert.ok(i >= 0, `找不到: ${head}`)
        let j = s.indexOf(tail, i + head.length)
        assert.ok(j >= 0, `找不到: ${tail}`)
        return s.slice(i + head.length, j)
    }

    let codeOfReadme = (title) => between(between(read('./README.md'), title, '\n## '), '```alias\n', '```')

    //examples, 以事件輸出一輪過程之範例, 三處同內容
    let examples = {
        'README之Example': () => codeOfReadme('#### Example:'),
        'src之JSDoc範例': () => between(read('./src/WDwdataBuilder.mjs'), ' * @example\n', '\n */').replace(/^ \* ?/gm, ''),
        'g.mjs': () => read('./g.mjs'),
    }

    //run, 於空資料夾內以子行程執行code(只改本套件之匯入路徑)
    let run = (tag, code) => {
        let fd = path.join(fdRoot, tag)
        rmTmp(fd)
        fs.mkdirSync(fd, { recursive: true })
        let ps = code.split(/'(?:\.|w-dwdata-builder)\/src\/WDwdataBuilder\.mjs'/)
        assert.equal(ps.length, 2, '範例須恰有一處匯入本套件')
        let url = pathToFileURL(path.resolve('./src/WDwdataBuilder.mjs')).href
        fs.writeFileSync(path.join(fd, 't.mjs'), ps.join(`'${url}'`), 'utf8')
        return new Promise((resolve) => {
            execFile(process.execPath, ['t.mjs'], { cwd: fd, windowsHide: true, timeout: 60000 }, (err, stdout, stderr) => {
                resolve({ code: err ? err.code : 0, stdout: stdout.replaceAll('\r\n', '\n'), stderr })
            })
        })
    }

    //linesDoc, 範例內以pre起首之註解列(所列之輸出)
    let linesDoc = (code, pre) => {
        return _.map(_.filter(code.split('\n'), (s) => s.startsWith(pre)), (s) => s.slice(pre.length))
    }

    //probe, 接於範例之後之檢查: 該輪結束後, 於兩資料夾放入非本輪各項之檔案與資料夾, 再呼叫範例之funDownload, 並以同一opt再執行一輪
    let probe = (funDownload) => `
        fs.writeFileSync(fdDwAttime + '/114000.json', '{"id":"114000"}', 'utf8')
        await ${funDownload}()
        let namesProbe = fs.readdirSync(fdDwAttime)
        fs.mkdirSync(fdDwCurrent + '/sub.json')
        fs.writeFileSync(fdDwCurrent + '/meta.txt', 'meta', 'utf8')
        let evProbe = await WDwdataBuilder(opt)
        let resProbe = await new Promise((resolve) => evProbe.on('end', resolve))
        console.log('PROBE' + JSON.stringify([namesProbe, 'funGetCurrent' in opt, resProbe.msgCancel, resProbe.compare]))
    `
    let compareSame = (n) => ({ numRemove: 0, numAdd: 0, numModify: 0, numSame: n })
    let readProbe = (r) => {
        assert.deepEqual([r.code, r.stderr], [0, ''])
        return JSON.parse(r.stdout.split('PROBE')[1])
    }

    _.each(_.keys(examples), (name, k) => {

        it(`${name}: 執行輸出與所列者相同`, async function() {
            let code = examples[name]()
            let r = await run(`out-${k}`, code)
            assert.deepEqual([r.code, r.stderr], [0, ''])
            let exp = linesDoc(code, '// ')
            assert.ok(exp.length > 0)
            assert.deepEqual(r.stdout.trimEnd().split('\n'), exp)
        })

        it(`${name}: funDownload寫入前清空fdDwAttime, 不給funGetCurrent而次輪判為無差異`, async function() {
            let wait = `\nawait new Promise((resolve) => ev.on('end', resolve))\n`
            let r = await run(`probe-${k}`, examples[name]() + wait + probe('funDownload'))
            assert.deepEqual(readProbe(r), [['114115.json', '114116.json'], false, 'no difference', compareSame(2)])
        })

        it(`${name}: 建構被拒時以原錯誤結束, 不另生TypeError`, async function() {
            let ps = examples[name]().split('    funModify,\n}')
            assert.equal(ps.length, 2)
            let r = await run(`reject-${k}`, ps.join('}'))
            assert.equal(r.code, 1)
            assert.ok(r.stderr.includes('invalid opt.funModify: must be a function'), r.stderr)
            assert.ok(!r.stderr.includes('TypeError'), r.stderr)
        })

    })

    it('README之用法: 執行輸出與所列者相同', async function() {
        let code = codeOfReadme('\n## 用法')
        let r = await run('usage-out', code)
        assert.deepEqual([r.code, r.stderr], [0, ''])
        let exp = linesDoc(code, '// => ')
        assert.ok(exp.length > 0)
        assert.deepEqual(r.stdout.trimEnd().split('\n'), exp)
    })

    it('README之用法: funDownload寫入前清空fdDwAttime, 不給funGetCurrent而次輪判為無差異', async function() {
        let r = await run('usage-probe', codeOfReadme('\n## 用法') + probe('opt.funDownload'))
        assert.deepEqual(readProbe(r), [['114116.json'], false, 'no difference', compareSame(1)])
    })

    //暫存檔移除時點於各文件須為同一句, 且只述於完全同步(有差異且全部成功之輪)移除
    it('README、JSDoc與規則帳本所述之暫存檔移除時點相同', function() {
        let zh = '可能留下暫存檔,於下一次有差異且全部處理成功之輪(完全同步)移除'
        assert.ok(read('./src/WDwdataBuilder.mjs').replaceAll('，', ',').includes(zh))
        let fnsRule = _.filter(fs.readdirSync('./sgud/rule'), (fn) => /^rulebook.*\.md$/.test(fn)) //帳本可能分冊, 合併比對
        assert.ok(_.map(fnsRule, (fn) => read(`./sgud/rule/${fn}`)).join('\n').includes(zh))
        let en = 'the temporary file can stay in `fdDwCurrent` until the next round that finds a difference and processes every item successfully'
        assert.ok(read('./README.md').includes(en))
        assert.ok(!read('./README.md').includes('until the next round in which every item succeeds'))
    })

    //監聽函數之reject已由依賴攔截並通報(行為見unit-syncCurrent之async監聽函數各案), 文件不得仍寫不攔截
    it('README與JSDoc不得寫async監聽函數之reject不攔截', function() {
        assert.ok(!/listeners are not caught/.test(read('./README.md')))
        assert.ok(!/reject不攔截/.test(read('./src/WDwdataBuilder.mjs')))
    })

})
