import fs from 'fs'
import path from 'path'
import _ from 'lodash-es'
import w from 'wsemi'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import assert from 'assert'
import WDwdataBuilder from '../src/WDwdataBuilder.mjs'


//選項讀取與資料夾關係(sgud/rule R-OPT-01~03):
//  選項經getOptReader讀取(只讀自有屬性), 給了而無效即reject; 檢測全部通過後才建立資料夾;
//  五個資料夾任兩個相同或互相包含即reject; 本套件建立之資料夾建不起來即reject
describe('opt', function() {

    //fdRoot, 各案使用獨立資料夾, 並以該資料夾為工作目錄執行, 使預設之相對路徑資料夾落於其內
    let fdRoot = path.resolve('./test/_tmp/opt')

    after(function() {
        w.fsDeleteFolder(fdRoot)
    })

    let getCase = (tag) => {
        let fd = path.join(fdRoot, tag)
        w.fsCleanFolder(fd)
        return fd
    }

    let inCwd = async (fd, fun) => {
        let cwdOri = process.cwd()
        process.chdir(fd)
        try {
            return await fun()
        }
        finally {
            process.chdir(cwdOri)
        }
    }

    let msgFun = (k) => `invalid opt.${k}: must be a function`
    let msgOverlap = 'invalid working folders: they must not be the same or contain one another'
    let msgReal = 'invalid working folders: they must be paths whose real location can be read'
    let msgFolder = (k) => `invalid ${k}: can not be created or used as a folder`
    let msgOptObj = 'invalid opt: must be a readable object'

    let keysFd = ['fdTagRemove', 'fdDwAttime', 'fdDwCurrent', 'fdTaskCpActualSrc', 'fdTaskCpSrc']
    let keysFdMade = ['fdDwAttime', 'fdDwCurrent', 'fdTaskCpActualSrc', 'fdTaskCpSrc']
    let keysFunReq = ['funDownload', 'funGetCurrent', 'funAdd', 'funModify', 'funRemove']
    let keysFunOpt = ['funAfterStart', 'funBeforeEnd']

    let defNames = {
        fdTagRemove: '_tagRemove',
        fdDwAttime: '_dwAttime',
        fdDwCurrent: '_dwCurrent',
        fdTaskCpActualSrc: '_taskCpActualSrc',
        fdTaskCpSrc: '_taskCpSrc',
    }
    let defMade = _.sortBy(_.map(keysFdMade, (k) => defNames[k]))

    let base = (over = {}) => {
        return {
            useShowLog: false,
            funDownload: async () => [],
            funGetCurrent: async () => [],
            funAdd: async () => {},
            funModify: async () => {},
            funRemove: async () => {},
            ...over,
        }
    }

    //run, 建構後等該輪end事件
    let run = async (opt) => {
        let ev = await WDwdataBuilder(opt)
        await new Promise((resolve) => ev.on('end', resolve))
    }

    //tryBuild, 回傳建構之錯誤; 建成者回傳null(仍等該輪結束, 免其後續作業落於他案)
    let tryBuild = async (...args) => {
        let ev
        try {
            ev = await WDwdataBuilder(...args)
        }
        catch (err) {
            return err
        }
        await new Promise((resolve) => ev.on('end', resolve))
        return null
    }

    //expectReject, 於空之案例資料夾內建構, 須以msg reject且不得留下任何新建之項目
    let expectReject = async (tag, opt, msg) => {
        let fd = getCase(tag)
        let err = await inCwd(fd, () => tryBuild(opt))
        assert.ok(err !== null, `須reject: ${tag}`)
        assert.strict.deepEqual(err.message, msg)
        assert.strict.deepEqual(fs.readdirSync(fd), [], `不得留下新建之資料夾: ${tag}`)
    }

    //withPatch, 暫時替換fs[name], 對match之路徑拋code之系統錯誤
    let withPatch = async (names, match, code, fun) => {
        let oris = {}
        _.each(names, (name) => {
            oris[name] = fs[name]
            fs[name] = function(p, ...rest) {
                if (match(path.resolve(String(p)))) {
                    let e = new Error(`mock ${code}`)
                    e.code = code
                    throw e
                }
                return oris[name].call(this, p, ...rest)
            }
        })
        try {
            return await fun()
        }
        finally {
            _.each(names, (name) => {
                fs[name] = oris[name]
            })
        }
    }

    //runRemove, 本輪下載a而前次有a與b(b待刪), 回傳funRemove收到之主鍵值
    let runRemove = async (over) => {
        let removed = []
        await run(base({
            funDownload: async () => [{ id: 'a' }],
            funGetCurrent: async () => [{ id: 'a' }, { id: 'b' }],
            funRemove: async (v) => {
                removed.push(v.id)
            },
            ...over,
        }))
        return removed
    }

    describe('opt本身', function() {

        _.each([
            ['陣列', () => Object.assign([], base())],
            ['函數', () => Object.assign(() => {}, base())],
            ['類別實例', () => Object.assign(new (class Opt {})(), base())],
            ['原型為他物件', () => Object.assign(Object.create({ a: 1 }), base())],
            ['數字', () => 123],
            ['字串', () => 'abc'],
            ['布林', () => true],
        ], ([name, gen]) => {
            it(`opt為${name}時reject`, async function() {
                await expectReject(`optType-${name}`, gen(), msgOptObj)
            })
        })

        _.each([['未給', []], ['undefined', [undefined]], ['null', [null]], ['空物件', [{}]]], ([name, args]) => {
            it(`opt為${name}時視為全部未給, 因必須之函數缺漏而reject`, async function() {
                let fd = getCase(`optNone-${name}`)
                let err = await inCwd(fd, () => tryBuild(...args))
                assert.strict.deepEqual(err.message, msgFun('funDownload'))
                assert.strict.deepEqual(fs.readdirSync(fd), [])
            })
        })

        it('opt為原型null之物件時照常', async function() {
            let fd = getCase('optNullProto')
            await inCwd(fd, () => run(Object.assign(Object.create(null), base())))
            assert.strict.deepEqual(fs.readdirSync(fd).sort(), defMade)
        })

        it('各選項只讀一次', async function() {
            let fd = getCase('optReadOnce')
            let counts = {}
            let vals = base({
                keyId: 'id',
                fdTagRemove: './a',
                fdDwAttime: './b',
                fdDwCurrent: './c',
                fdTaskCpActualSrc: './d',
                fdTaskCpSrc: './e',
                funAfterStart: async () => {},
                funBeforeEnd: async () => {},
                timeToleranceRemove: 0,
                srLog: {},
            })
            let opt = {}
            _.each(vals, (v, k) => {
                Object.defineProperty(opt, k, {
                    enumerable: true,
                    get: () => {
                        counts[k] = (counts[k] || 0) + 1
                        return v
                    },
                })
            })
            await inCwd(fd, () => run(opt))
            assert.strict.deepEqual(counts, _.mapValues(vals, () => 1))
        })

        it('讀取即拋錯之嚴格選項reject固定訊息(不帶原錯誤)', async function() {
            let opt = base()
            Object.defineProperty(opt, 'timeToleranceRemove', {
                enumerable: true,
                get: () => {
                    throw new Error('secret')
                },
            })
            await expectReject('optGetterThrows', opt, 'invalid opt.timeToleranceRemove: must be a non-negative integer')
        })

        it('原型鏈上之funAfterStart不採用', async function() {
            let fd = getCase('protoFun')
            let n = 0
            Object.prototype.funAfterStart = () => { //eslint-disable-line no-extend-native
                n++
            }
            try {
                await inCwd(fd, () => run(base()))
            }
            finally {
                delete Object.prototype.funAfterStart
            }
            assert.strict.equal(n, 0)
        })

        it('原型鏈上之timeToleranceRemove與fdDwAttime不採用', async function() {
            let fd = getCase('protoValue')
            let removed
            Object.prototype.timeToleranceRemove = 3600000 //eslint-disable-line no-extend-native
            Object.prototype.fdDwAttime = './_protoAttime' //eslint-disable-line no-extend-native
            try {
                removed = await inCwd(fd, () => runRemove({}))
            }
            finally {
                delete Object.prototype.timeToleranceRemove
                delete Object.prototype.fdDwAttime
            }
            assert.strict.deepEqual(removed, ['b'])
            assert.strict.deepEqual(fs.readdirSync(fd).sort(), defMade) //防抖未啟用(無待刪標記夾), 未採用原型鏈上之資料夾
        })

    })

    describe('必須之函數', function() {

        it('缺必須之函數而reject時不留下任何預設資料夾(不論訊息)', async function() {
            let fd = getCase('reqNoFolder')
            let err = await inCwd(fd, () => tryBuild(base({ funDownload: undefined })))
            assert.ok(err !== null)
            assert.strict.deepEqual(fs.readdirSync(fd), [])
        })

        it('五個必須之函數給同步函數時照常', async function() {
            let fd = getCase('reqSync')
            let added = []
            await inCwd(fd, () => run(base({
                funDownload: () => [{ id: 'a' }],
                funGetCurrent: () => [],
                funAdd: (v) => {
                    added.push(v.id)
                },
                funModify: () => {},
                funRemove: () => {},
            })))
            assert.strict.deepEqual(added, ['a'])
        })

        _.each(keysFunReq, (k) => {
            _.each([['未給', undefined], ['null', null], ['數字', 1], ['字串', 'fn'], ['物件', {}], ['陣列', []]], ([name, v]) => {
                it(`${k}為${name}時reject且不建立資料夾`, async function() {
                    await expectReject(`req-${k}-${name}`, base({ [k]: v }), msgFun(k))
                })
            })
        })

    })

    describe('funAfterStart與funBeforeEnd', function() {

        _.each(keysFunOpt, (k) => {
            _.each([['數字', 1], ['字串', 'fn'], ['布林', false], ['物件', {}], ['陣列', []]], ([name, v]) => {
                it(`${k}為${name}時reject且不建立資料夾`, async function() {
                    await expectReject(`optFun-${k}-${name}`, base({ [k]: v }), msgFun(k))
                })
            })
            _.each([['未給', undefined], ['null', null]], ([name, v]) => {
                it(`${k}為${name}時照常`, async function() {
                    let fd = getCase(`optFunNone-${k}-${name}`)
                    await inCwd(fd, () => run(base({ [k]: v })))
                    assert.strict.deepEqual(fs.readdirSync(fd).sort(), defMade)
                })
            })
        })

        it('同步與async函數皆於每輪各呼叫一次', async function() {
            let fd = getCase('optFunCalled')
            let calls = []
            await inCwd(fd, () => run(base({
                funDownload: async () => [{ id: 'a' }],
                funAfterStart: () => {
                    calls.push('afterStart')
                },
                funBeforeEnd: async () => {
                    calls.push('beforeEnd')
                },
            })))
            assert.strict.deepEqual(calls, ['afterStart', 'beforeEnd'])
        })

    })

    describe('timeToleranceRemove', function() {

        let msg = 'invalid opt.timeToleranceRemove: must be a non-negative integer'

        _.each([
            ['帶單位字串', '1h'],
            ['空字串', ''],
            ['空白字串', '  '],
            ['十六進位字串', '0x10'],
            ['二進位字串', '0b1'],
            ['超出安全整數範圍之值', 1e21],
            ['負數', -1],
            ['負數字串', '-1'],
            ['小數', 3600000.5],
            ['小數字串', '1.5'],
            ['NaN', NaN],
            ['Infinity', Infinity],
            ['布林', true],
            ['物件', {}],
            ['陣列', [5]],
        ], ([name, v]) => {
            it(`給${name}時reject且不建立資料夾`, async function() {
                await expectReject(`ttr-${name}`, base({ timeToleranceRemove: v }), msg)
            })
        })

        _.each([['未給', undefined], ['null', null], ['0', 0], ['字串0', '0'], ['-0', -0]], ([name, v]) => {
            it(`給${name}時不防抖, 待刪項當輪即刪除`, async function() {
                let fd = getCase(`ttr0-${name}`)
                let removed = await inCwd(fd, () => runRemove({ timeToleranceRemove: v }))
                assert.strict.deepEqual(removed, ['b'])
                assert.ok(!fs.existsSync(path.join(fd, defNames.fdTagRemove)))
            })
        })

        _.each([['數值', 3600000], ['數字字串', '3600000'], ['前後有空白之數字字串', ' 3600000 ']], ([name, v]) => {
            it(`給正值之${name}時防抖啟用, 待刪項記入預設之待刪標記夾`, async function() {
                let fd = getCase(`ttrOn-${name}`)
                let removed = await inCwd(fd, () => runRemove({ timeToleranceRemove: v }))
                assert.strict.deepEqual(removed, ['b'])
                assert.strict.equal(fs.readdirSync(path.join(fd, defNames.fdTagRemove)).length, 1)
            })
        })

    })

    describe('keyId', function() {

        let msg = 'invalid opt.keyId: must be a non-empty string'

        _.each([
            ['數字', 123],
            ['空字串', ''],
            ['空白字串', '   '],
            ['陣列', ['id']],
            ['物件', {}],
            ['布林', true],
            ['字串物件', new String('id')], //eslint-disable-line no-new-wrappers
        ], ([name, v]) => {
            it(`給${name}時reject且不建立資料夾`, async function() {
                await expectReject(`keyId-${name}`, base({ keyId: v }), msg)
            })
        })

        _.each([['未給', undefined, 'id'], ['null', null, 'id'], ['自訂鍵', 'uid', 'uid']], ([name, v, k]) => {
            it(`給${name}時以${k}為主鍵比對`, async function() {
                let fd = getCase(`keyIdOk-${name}`)
                let added = []
                await inCwd(fd, () => run(base({
                    keyId: v,
                    funDownload: async () => [{ [k]: 'x1', ver: 1 }, { [k]: 'x2', ver: 1 }],
                    funAdd: async (o) => {
                        added.push(o[k])
                    },
                })))
                assert.strict.deepEqual(added, ['x1', 'x2'])
            })
        })

    })

    describe('資料夾選項', function() {

        let msgs = (k) => ({
            empty: `invalid opt.${k}: must be a non-empty string`,
            blank: `invalid opt.${k}: must be a non-blank string`,
            nul: `invalid opt.${k}: must not contain a NUL character`,
        })

        _.each(keysFd, (k) => {
            _.each([
                ['數字', 123, 'empty'],
                ['空字串', '', 'empty'],
                ['陣列', ['./a'], 'empty'],
                ['物件', {}, 'empty'],
                ['布林', true, 'empty'],
                ['空白字串', '   ', 'blank'],
                ['全形空白字串', '　', 'blank'],
                ['含NUL字元', './a\u0000b', 'nul'],
            ], ([name, v, kind]) => {
                it(`${k}給${name}時reject且不於工作目錄建立預設資料夾`, async function() {
                    await expectReject(`fd-${k}-${name}`, base({ [k]: v }), msgs(k)[kind])
                })
            })
        })

        _.each([['未給', undefined], ['null', null]], ([name, v]) => {
            it(`五個資料夾${name}時用預設名稱`, async function() {
                let fd = getCase(`fdDef-${name}`)
                let opt = base()
                _.each(keysFd, (k) => {
                    opt[k] = v
                })
                await inCwd(fd, () => run(opt))
                assert.strict.deepEqual(fs.readdirSync(fd).sort(), defMade)
            })
        })

        _.each([
            ['相對路徑', (fd, k) => `./${k}`],
            ['結尾有分隔字元', (fd, k) => `./${k}/`],
            ['絕對路徑', (fd, k) => path.join(fd, k)],
            ['含回上層之段', (fd, k) => `./x/../${k}`],
            ['中文與空白', (fd, k) => `./資料 ${k}`],
        ], ([name, gen]) => {
            it(`資料夾給${name}時照用並建立於所指位置`, async function() {
                let fd = getCase(`fdForm-${name}`)
                let opt = base()
                _.each(keysFd, (k) => {
                    opt[k] = gen(fd, k)
                })
                await inCwd(fd, () => run(opt))
                let exp = _.sortBy(_.map(keysFdMade, (k) => path.basename(path.resolve(fd, gen(fd, k)))))
                assert.strict.deepEqual(fs.readdirSync(fd).filter((v) => v !== 'x').sort(), exp)
            })
        })

        it('既有之資料夾與指向資料夾之連結照用, 不改其內容', async function() {
            let fd = getCase('fdLink')
            let target = path.join(fd, 'target')
            fs.mkdirSync(target)
            fs.writeFileSync(path.join(target, 'keep.txt'), 'keep', 'utf8')
            fs.mkdirSync(path.join(fd, 'exist'))
            let link = path.join(fd, 'link')
            fs.symlinkSync(target, link, 'junction')
            await inCwd(fd, () => run(base({
                fdDwAttime: './exist',
                fdTaskCpSrc: './link',
            })))
            assert.ok(fs.lstatSync(link).isSymbolicLink())
            assert.strict.deepEqual(fs.readFileSync(path.join(target, 'keep.txt'), 'utf8'), 'keep')
        })

    })

    describe('資料夾相同或互相包含', function() {

        let pairs = []
        _.each(keysFd, (a, i) => {
            _.each(keysFd.slice(i + 1), (b) => {
                pairs.push([a, b])
            })
        })

        assert.strict.equal(pairs.length, 10) //五個資料夾兩兩一組

        _.each(pairs, ([a, b]) => {
            _.each([
                ['相同', './shared', './shared'],
                ['前含後', './p', './p/q'],
                ['後含前', './p/q', './p'],
            ], ([name, va, vb]) => {
                it(`${a}與${b}${name}時reject且不建立任何資料夾`, async function() {
                    await expectReject(`rel-${a}-${b}-${name}`, base({ [a]: va, [b]: vb }), msgOverlap)
                })
            })
        })

        _.each([
            ['結尾分隔字元之同一夾', { fdDwAttime: './s', fdDwCurrent: './s/' }],
            ['回上層之段指向同一夾', { fdDwAttime: './s', fdDwCurrent: './x/../s' }],
            ['絕對與相對指向同一夾', { fdDwAttime: './s', fdDwCurrent: path.resolve(fdRoot, 'rel-abs', 's') }, 'rel-abs'],
            ['預設之fdDwCurrent含待刪標記夾', { fdTagRemove: './_dwCurrent/_tagRemove' }],
            ['預設之fdDwAttime含任務紀錄夾', { fdTaskCpSrc: './_dwAttime/_taskCpSrc' }],
            ['fdDwCurrent為工作目錄而含其他預設夾', { fdDwCurrent: '.' }],
        ], ([name, over, tag]) => {
            it(`${name}時reject且不建立任何資料夾`, async function() {
                await expectReject(tag || `relOther-${name}`, base(over), msgOverlap)
            })
        })

        it('Windows上僅大小寫不同者視為相同, 其他平台視為不同', async function() {
            let over = { fdDwAttime: './Same', fdDwCurrent: './same' }
            if (process.platform === 'win32') {
                await expectReject('relCase', base(over), msgOverlap)
            }
            else {
                let fd = getCase('relCase')
                await inCwd(fd, () => run(base(over)))
                assert.ok(fs.existsSync(path.join(fd, 'Same')) && fs.existsSync(path.join(fd, 'same')))
            }
        })

        it('磁碟機代號即該磁碟機之工作目錄, 其他預設夾位於其內時reject', async function() {
            if (process.platform !== 'win32') {
                this.skip()
            }
            let drive = path.parse(fdRoot).root.slice(0, 2)
            await expectReject('relDrive', base({ fdDwCurrent: drive }), msgOverlap)
        })

        //linkCase, 於案例夾內建立夾mk(各放1檔)與連結links(junction), 建構後須以msg reject: 不得新建任何項目、既有夾內之檔不動; 結束前先拆連結(只移除連結本身)並回驗連結目標
        let linkCase = async (tag, { mk, links, over, msg }) => {
            let fd = getCase(tag)
            _.each(mk, (v) => {
                fs.mkdirSync(path.join(fd, v), { recursive: true })
                fs.writeFileSync(path.join(fd, v, 'keep.txt'), v, 'utf8')
            })
            _.each(links, (to, from) => {
                fs.symlinkSync(path.join(fd, to), path.join(fd, from), 'junction')
            })
            let before = fs.readdirSync(fd).sort()
            try {
                let err = await inCwd(fd, () => tryBuild(base(over)))
                assert.ok(err !== null, `須reject: ${tag}`)
                assert.strict.deepEqual(err.message, msg)
                assert.ok(!err.message.includes(fd))
                assert.strict.deepEqual(fs.readdirSync(fd).sort(), before)
            }
            finally {
                _.each(_.keys(links), (from) => {
                    fs.rmdirSync(path.join(fd, from))
                })
            }
            _.each(mk, (v) => {
                assert.strict.deepEqual(fs.readFileSync(path.join(fd, v, 'keep.txt'), 'utf8'), v)
            })
        }

        _.each(pairs, ([a, b]) => {
            _.each([
                ['後者經連結落在前者之內', './real', './link'],
                ['前者經連結落在後者之內', './link', './real'],
            ], ([name, va, vb]) => {
                it(`${a}與${b}: ${name}時reject, 各夾內容不動`, async function() {
                    await linkCase(`lnk-${a}-${b}-${name}`, {
                        mk: ['real/sub'],
                        links: { link: 'real/sub' },
                        over: { [a]: va, [b]: vb },
                        msg: msgOverlap,
                    })
                })
            })
        })

        it('兩個不同之連結指向同一資料夾時reject', async function() {
            await linkCase('lnkSame', {
                mk: ['real'],
                links: { l1: 'real', l2: 'real' },
                over: { fdTaskCpSrc: './l1', fdDwCurrent: './l2' },
                msg: msgOverlap,
            })
        })

        it('尚不存在之資料夾經連結落在另一夾之內時reject', async function() {
            await linkCase('lnkMissing', {
                mk: ['real'],
                links: { link: 'real' },
                over: { fdTaskCpSrc: './link/new/task', fdDwCurrent: './real' },
                msg: msgOverlap,
            })
        })

        _.each(keysFd, (k) => {
            it(`${k}為懸空之連結(實際位置無從判定)時reject, 不得當成沒有重疊`, async function() {
                await linkCase(`lnkDangling-${k}`, {
                    mk: [],
                    links: { dangling: 'nowhere' },
                    over: { [k]: './dangling' },
                    msg: msgReal,
                })
            })
        })

        it('經連結而實際位置互不相干者照常', async function() {
            let fd = getCase('lnkOk')
            fs.mkdirSync(path.join(fd, 'outside'))
            fs.symlinkSync(path.join(fd, 'outside'), path.join(fd, 'link'), 'junction')
            await inCwd(fd, () => run(base({ fdTaskCpSrc: './link' })))
            fs.rmdirSync(path.join(fd, 'link'))
            assert.ok(fs.statSync(path.join(fd, 'outside')).isDirectory())
        })

        it('選項與資料夾關係皆不合者, 先回報選項', async function() {
            await expectReject('relOrder', base({ fdDwAttime: './s', fdDwCurrent: './s', funAdd: 1 }), msgFun('funAdd'))
        })

        _.each([
            ['名稱前綴相同但不包含', ['./a', './ab', './abc', './abcd', './abcde']],
            ['同一上層之兄弟', ['./p/a', './p/b', './p/c', './p/d', './p/e']],
            ['兄弟而名稱以點起首', ['./p/..a', './p/a', './p/..b', './p/...c', './p/.a']],
        ], ([name, vals]) => {
            it(`${name}者照常`, async function() {
                let fd = getCase(`relOk-${name}`)
                let opt = base()
                _.each(keysFd, (k, i) => {
                    opt[k] = vals[i]
                })
                await inCwd(fd, () => run(opt))
                _.each(keysFdMade, (k) => {
                    assert.ok(fs.statSync(path.resolve(fd, opt[k])).isDirectory(), k)
                })
            })
        })

    })

    describe('資料夾建不起來', function() {

        //catchBuild, 建構之錯誤與funDownload呼叫次數
        let catchBuild = async (fd, over) => {
            let n = 0
            let err = await inCwd(fd, () => tryBuild(base({
                funDownload: async () => {
                    n++
                    return []
                },
                ...over,
            })))
            return { err, n }
        }

        _.each(keysFdMade, (k) => {

            it(`${k}之位置被檔案占用時reject固定訊息(code為ENOTDIR、無其他屬性), 不建立事件流程, 檔案保留`, async function() {
                let fd = getCase(`busy-${k}`)
                fs.writeFileSync(path.join(fd, 'occupied'), 'x', 'utf8')
                let { err, n } = await catchBuild(fd, { [k]: './occupied' })
                assert.strict.deepEqual([err.message, err.code, Object.keys(err), err.cause], [msgFolder(k), 'ENOTDIR', ['code'], undefined])
                await w.delay(100)
                assert.strict.equal(n, 0)
                assert.strict.deepEqual(fs.readFileSync(path.join(fd, 'occupied'), 'utf8'), 'x')
            })

            it(`${k}之上層為檔案時reject固定訊息, 系統錯誤碼於code`, async function() {
                let fd = getCase(`parent-${k}`)
                fs.writeFileSync(path.join(fd, 'file'), 'x', 'utf8')
                let codeExp
                try {
                    fs.mkdirSync(path.join(fd, 'file', 'sub'), { recursive: true })
                }
                catch (err) {
                    codeExp = err.code
                }
                assert.ok(typeof codeExp === 'string' && codeExp !== '')
                let { err, n } = await catchBuild(fd, { [k]: './file/sub' })
                assert.strict.deepEqual([err.message, err.code, n], [msgFolder(k), codeExp, 0])
            })

            it(`${k}之建立遭拒(EPERM)時reject固定訊息(不帶路徑), 系統錯誤碼於code`, async function() {
                let fd = getCase(`eperm-${k}`)
                let target = path.join(fd, 'deny')
                let { err } = await withPatch(['mkdirSync'], (p) => p === target, 'EPERM', () => catchBuild(fd, { [k]: './deny' }))
                assert.strict.deepEqual([err.message, err.code], [msgFolder(k), 'EPERM'])
                assert.ok(!err.message.includes(fd))
            })

        })

        //既有資料夾以跟進連結之stat判定(prepFolder), 不依lstat: 現行於建構時不取其lstat, 故只驗替身確有作用而不驗次數; 改以lstat判定者此案轉紅
        it('既有資料夾之lstat一時遭拒時不因此reject', async function() {
            let fd = getCase('denied-lstat')
            let target = path.join(fd, 'exist')
            fs.mkdirSync(target)
            await inCwd(fd, async () => {
                let ev = await withPatch(['lstatSync'], (p) => p === target, 'EACCES', () => {
                    assert.throws(() => fs.lstatSync(target), { code: 'EACCES' })
                    return WDwdataBuilder(base({ fdDwAttime: './exist' }))
                })
                await new Promise((resolve) => ev.on('end', resolve))
            })
            assert.ok(fs.statSync(target).isDirectory())
        })

        it('既有資料夾之stat遭拒(無從判定是否與他夾為同一處)時reject, 不得當成沒有重疊', async function() {
            let fd = getCase('denied-stat')
            let target = path.join(fd, 'exist')
            fs.mkdirSync(target)
            let { err, n } = await withPatch(['statSync'], (p) => p === target, 'EACCES', () => catchBuild(fd, { fdDwAttime: './exist' }))
            assert.strict.deepEqual([err.message, err.code, n], [msgReal, undefined, 0])
            assert.strict.deepEqual(fs.readdirSync(fd), ['exist'])
        })

    })

    describe('useShowLog與srLog', function() {

        //logged, funDownload拋錯之一輪是否有console輸出
        let logged = async (tag, over) => {
            let fd = getCase(tag)
            let n = 0
            let consoleLogOri = console.log
            console.log = () => {
                n++
            }
            try {
                await inCwd(fd, () => run(base({
                    funDownload: async () => {
                        throw new Error('mock download')
                    },
                    ...over,
                })))
            }
            finally {
                console.log = consoleLogOri
            }
            return n > 0
        }

        _.each([['未給', undefined, true], ['null', null, true], ['字串false', 'false', true], ['0', 0, true], ['true', true, true], ['false', false, false]], ([name, v, exp]) => {
            it(`useShowLog給${name}時${exp ? '' : '不'}輸出`, async function() {
                assert.strict.equal(await logged(`showLog-${name}`, { useShowLog: v }), exp)
            })
        })

        //本套件自身之提示(監聽函數拋錯而未監聽error事件): 一項失敗且成功項找不到數據檔時發出warn事件, 監聽函數於該事件拋錯
        _.each([['未給', undefined, true], ['null', null, true], ['false', false, false]], ([name, v, exp]) => {
            it(`useShowLog給${name}時本套件自身之監聽錯誤提示${exp ? '亦' : '不'}輸出`, async function() {
                let fd = getCase(`showLogOwn-${name}`)
                let heads = []
                let consoleLogOri = console.log
                console.log = (...args) => {
                    heads.push(args[0])
                }
                try {
                    await inCwd(fd, async () => {
                        let ev = await WDwdataBuilder(base({
                            useShowLog: v,
                            funDownload: async () => [{ id: 'a' }, { id: 'b' }],
                            funAdd: async (o) => {
                                if (o.id === 'b') {
                                    throw new Error('mock add')
                                }
                            },
                        }))
                        ev.on('change', (m) => {
                            if (m.event === 'move-data-to-current') {
                                throw new Error('mock listener')
                            }
                        })
                        await new Promise((resolve) => ev.on('end', resolve))
                    })
                }
                finally {
                    console.log = consoleLogOri
                }
                assert.strict.equal(heads.includes('change listener failed'), exp)
            })
        })

        it('useShowLog給無效值且debug為true時, 以本套件之名稱與預設值警告', async function() {
            getOptReader.resetWarned()
            let fd = getCase('showLogWarn')
            let msgs = []
            await inCwd(fd, () => run(base({ useShowLog: 'x', debug: true, funLog: (msg) => msgs.push(msg) })))
            assert.strict.deepEqual(msgs, ['[w-dwdata-builder WDwdataBuilder] invalid opt.useShowLog: must be a boolean, using default true'])
        })

        _.each([['未給', undefined], ['null', null], ['數字', 1], ['字串', 'x'], ['空物件', {}], ['各函數非函數', { info: 1, warn: 'w', error: null }]], ([name, v]) => {
            it(`srLog給${name}時照常完成一輪`, async function() {
                let fd = getCase(`srLog-${name}`)
                await inCwd(fd, () => run(base({ srLog: v, funDownload: async () => [{ id: 'a' }] })))
                assert.strict.deepEqual(fs.readdirSync(fd).sort(), defMade)
            })
        })

    })

})
