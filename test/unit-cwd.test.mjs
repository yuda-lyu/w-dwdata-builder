import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert/strict'


//工作資料夾於呼叫當下定案為絕對路徑(sgud/rule R-OPT-04): 呼叫後使用端改變工作目錄者, 各階段仍只操作呼叫當下所指之資料夾
//切換工作目錄只於子行程(test/tools/cwdChild.mjs)內為之
describe('cwd', function() {

    let fdRoot = path.resolve('./test/_tmp/cwd')
    let fpChild = path.resolve('./test/tools/cwdChild.mjs')

    after(function() {
        fs.rmSync(fdRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) //曾作子行程工作目錄之夾, 子行程結束後短時間內可能刪不掉
    })

    let names = {
        fdTagRemove: '_tagRemove',
        fdDwAttime: '_dwAttime',
        fdDwCurrent: '_dwCurrent',
        fdTaskCpActualSrc: '_taskCpActualSrc',
        fdTaskCpSrc: '_taskCpSrc',
    }

    //snap, 資料夾內全部檔案(以/分隔之相對路徑)與其內容; 空資料夾以結尾為/之鍵表示
    let snap = (fd, rel = '') => {
        let r = {}
        for (let e of fs.readdirSync(path.join(fd, rel), { withFileTypes: true })) {
            let k = `${rel}${e.name}`
            if (e.isDirectory()) {
                let sub = snap(fd, `${k}/`)
                Object.assign(r, _.isEmpty(sub) ? { [`${k}/`]: '' } : sub)
            }
            else {
                r[k] = fs.readFileSync(path.join(fd, k), 'utf8')
            }
        }
        return r
    }

    //runChild, 甲夾有前次數據, 乙夾有同名資料夾而內容不同; 於甲夾呼叫後切換到乙夾, 回傳子行程之結果與兩夾內容
    let runChild = (tag, genOpt, idFail = '') => {
        let fdA = path.join(fdRoot, tag, 'a')
        let fdB = path.join(fdRoot, tag, 'b')
        w.fsCleanFolder(fdA)
        w.fsCleanFolder(fdB)
        _.each(names, (name) => {
            fs.mkdirSync(path.join(fdA, name))
            fs.mkdirSync(path.join(fdB, name))
            fs.writeFileSync(path.join(fdB, name, 'decoy.json'), JSON.stringify({ id: 'decoy', name }), 'utf8')
        })
        for (let item of [{ id: 'same', v: 1 }, { id: 'mod', v: 1 }, { id: 'old', v: 1 }]) {
            fs.writeFileSync(path.join(fdA, names.fdDwCurrent, `${item.id}.json`), JSON.stringify(item), 'utf8')
        }
        let before = snap(fdB)
        let r = spawnSync(process.execPath, [fpChild, fdA, fdB, JSON.stringify(genOpt(fdA)), idFail], { windowsHide: true, encoding: 'utf8', timeout: 60000 })
        assert.equal(r.status, 0, r.stderr)
        assert.deepEqual(snap(fdB), before, '呼叫後所切換到之資料夾不得改變')
        let current = _.pickBy(_.mapKeys(snap(path.join(fdA, names.fdDwCurrent)), (v, k) => k), (v, k) => k.endsWith('.json'))
        return { ...JSON.parse(r.stdout), current, a: snap(fdA) }
    }

    let gens = {
        '相對路徑': () => _.mapValues(names, (v) => `./${v}`),
        '未給(用預設之相對路徑)': () => ({}),
        '絕對路徑': (fdA) => _.mapValues(names, (v) => path.join(fdA, v)),
    }

    _.each(gens, (genOpt, name) => {

        it(`資料夾${name}而呼叫後改變工作目錄, 全部成功之輪: 讀取前次數據與完全同步皆於呼叫當下之資料夾`, function() {
            let r = runChild(`full-${name}`, genOpt)
            assert.deepEqual(r.errors, [])
            assert.deepEqual(r.calls, ['remove old', 'add neu', 'modify mod'])
            assert.deepEqual(r.result, {
                success: { add: ['neu'], modify: ['mod'], remove: ['old'] },
                failed: [],
                msgCancel: '',
                compare: { numRemove: 1, numAdd: 1, numModify: 1, numSame: 1 },
            })
            assert.deepEqual(r.current, {
                'mod.json': JSON.stringify({ id: 'mod', v: 2 }),
                'neu.json': JSON.stringify({ id: 'neu', v: 1 }),
                'same.json': JSON.stringify({ id: 'same', v: 1 }),
            })
        })

        it(`資料夾${name}而呼叫後改變工作目錄, 有失敗項之輪: 逐項搬移於呼叫當下之資料夾`, function() {
            let r = runChild(`items-${name}`, genOpt, 'neu')
            assert.deepEqual(_.map(r.result.failed, 'id'), ['neu'])
            assert.deepEqual(r.result.success, { add: [], modify: ['mod'], remove: ['old'] })
            assert.deepEqual(r.current, {
                'mod.json': JSON.stringify({ id: 'mod', v: 2 }),
                'same.json': JSON.stringify({ id: 'same', v: 1 }),
            })
        })

        it(`資料夾${name}而呼叫後改變工作目錄, 啟用刪除防抖者: 待刪標記建立於呼叫當下之資料夾`, function() {
            let r = runChild(`tag-${name}`, (fdA) => ({ ...genOpt(fdA), timeToleranceRemove: 3600000 }))
            assert.deepEqual(r.errors, [])
            assert.deepEqual(r.result.success.remove, ['old'])
            assert.equal(_.filter(_.keys(r.a), (k) => k.startsWith(`${names.fdTagRemove}/`) && k !== `${names.fdTagRemove}/`).length, 1)
        })

    })

    it('呼叫當下讀不到工作目錄者: 給相對路徑之鍵以固定訊息拒絕, 不拋出其他錯誤', function() {
        let fd = path.join(fdRoot, 'nocwd')
        w.fsCleanFolder(path.join(fd, 'a'))
        let code = `
            import fs from 'fs'
            let { default: WDwdataBuilder } = await import(process.argv[1])
            let base = JSON.parse(process.argv[2])
            if (process.platform === 'win32') { //Windows不能刪除使用中之工作目錄, 以替身模擬
                process.cwd = () => {
                    throw Object.assign(new Error('ENOENT: process.cwd failed'), { code: 'ENOENT' })
                }
            }
            else {
                let fdw = process.cwd()
                process.chdir(fdw) //清除Node所保留之工作目錄, 否則刪除後process.cwd()仍回傳原值
                fs.rmdirSync(fdw)
            }
            let f = async () => []
            let rs = []
            for (let key of Object.keys(base)) {
                let opt = { ...base, [key]: 'x/' + key, useShowLog: false, funDownload: f, funAdd: f, funModify: f, funRemove: f }
                rs.push(await WDwdataBuilder(opt).then(() => 'resolved', (err) => err.message))
            }
            console.log(JSON.stringify(rs))`
        let base = _.mapValues(names, (v) => path.join(fd, 'b', v))
        let src = pathToFileURL(path.resolve('./src/WDwdataBuilder.mjs')).href
        let r = spawnSync(process.execPath, ['--input-type=module', '-e', code, src, JSON.stringify(base)], { cwd: path.join(fd, 'a'), windowsHide: true, encoding: 'utf8', timeout: 60000 })
        assert.deepEqual([r.status, r.stderr], [0, ''])
        assert.deepEqual(JSON.parse(r.stdout), _.map(_.keys(names), () => 'invalid working folders: they must be paths whose real location can be read'))
    })

})
