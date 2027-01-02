import fs from 'fs'
import path from 'path'
import util from 'util'
import { createRequire } from 'module'
import _ from 'lodash-es'
import w from 'wsemi'
import corpus from 'wsemi/src/_diagCases.mjs'
import assert from 'assert'
import WDwdataBuilder from '../src/WDwdataBuilder.mjs'


//結束前依本輪結果更新fdDwCurrent(sgud/rule R-DW-01):
//  本輪取消(msgCancel有值)時不同步;
//  比對出之項全部處理成功時將fdDwAttime完全同步至fdDwCurrent;
//  其餘僅搬移處理成功之項(<主鍵值>.json), 處理失敗與未處理之項維持前次內容, 下輪重試
describe('syncCurrent', function() {

    //fdRoot, 各案使用獨立資料夾
    let fdRoot = `./test/_tmp/syncCurrent`

    after(function() {
        w.fsDeleteFolder(fdRoot)
    })

    //getEnv, 建立一案之各資料夾, fdAttimeSub與fdCurrentSub供指定fdDwAttime與fdDwCurrent之相對位置
    let getEnv = (tag, { fdAttimeSub = 'dwAttime', fdCurrentSub = 'dwCurrent' } = {}) => {
        let fd = `${fdRoot}/${tag}`
        w.fsCleanFolder(fd)
        let env = {
            fd,
            fdTagRemove: `${fd}/tagRemove`,
            fdDwAttime: `${fd}/${fdAttimeSub}`,
            fdDwCurrent: `${fd}/${fdCurrentSub}`,
            fdTaskCpActualSrc: `${fd}/taskCpActualSrc`,
            fdTaskCpSrc: `${fd}/taskCpSrc`,
        }
        w.fsCreateFolder(env.fdDwAttime)
        w.fsCreateFolder(env.fdDwCurrent)
        return env
    }

    //snap, 取得資料夾內全部檔案之{相對路徑: 內容}
    let snap = (fd, pre = '') => {
        let r = {}
        _.each(fs.readdirSync(fd, { withFileTypes: true }), (v) => {
            let fp = `${fd}/${v.name}`
            if (v.isDirectory()) {
                Object.assign(r, snap(fp, `${pre}${v.name}/`))
            }
            else {
                r[`${pre}${v.name}`] = fs.readFileSync(fp, 'utf8')
            }
        })
        return r
    }

    //writeItem, 一項存為<主鍵值>.json
    let writeItem = (fd, item, keyId = 'id') => {
        fs.writeFileSync(`${fd}/${item[keyId]}.json`, JSON.stringify(item), 'utf8')
    }

    //readItems, 讀取資料夾第1層之各json檔
    let readItems = (fd) => {
        let items = []
        _.each(fs.readdirSync(fd, { withFileTypes: true }), (v) => {
            if (!v.isDirectory() && _.endsWith(v.name, '.json')) {
                items.push(JSON.parse(fs.readFileSync(`${fd}/${v.name}`, 'utf8')))
            }
        })
        return items
    }

    //toFiles, 各項以writeItem存放時之{檔名: 內容}
    let toFiles = (items, keyId = 'id') => {
        let r = {}
        _.each(items, (v) => {
            r[`${v[keyId]}.json`] = JSON.stringify(v)
        })
        return r
    }

    //old, neu, 前次與本次之項, 各項內容皆相異
    let old = (id) => {
        return { id, ver: '1', note: `old-${id}` }
    }
    let neu = (id) => {
        return { id, ver: '2', note: `new-${id}` }
    }

    //itemsCur, itemsDw, 前次數據與本輪下載數據: 新增a1與a2, 變更m1與m2, 刪除r1與r2, 相同s1
    let itemsCur = [old('m1'), old('m2'), old('r1'), old('r2'), old('s1')]
    let itemsDw = [neu('a1'), neu('a2'), neu('m1'), neu('m2'), old('s1')]

    //txtSame, 本輪下載之s1內容: 物件與前次相同而檔案文字不同, 用以分辨相同項有無被搬移
    let txtSame = JSON.stringify(old('s1'), null, 2)

    //putCurrent, 預置前次數據
    let putCurrent = (env, items = itemsCur, keyId = 'id') => {
        _.each(items, (v) => {
            writeItem(env.fdDwCurrent, v, keyId)
        })
    }

    //run, 執行一輪偵測, 至end事件後回傳各接收端所得
    let run = async(env, opt = {}) => {

        let keyId = _.get(opt, 'keyId', 'id')
        let download = _.get(opt, 'download', itemsDw)
        let fails = {
            add: _.get(opt, 'failAdd', []),
            modify: _.get(opt, 'failModify', []),
            remove: _.get(opt, 'failRemove', []),
        }

        //funDownload, 清空fdDwAttime後每項存為<主鍵值>.json, s1以不同之檔案文字存放
        let funDownload = _.get(opt, 'funDownload', async() => {
            w.fsCleanFolder(env.fdDwAttime)
            _.each(download, (v) => {
                writeItem(env.fdDwAttime, v, keyId)
            })
            if (_.some(download, (v) => {
                return v[keyId] === 's1'
            })) {
                fs.writeFileSync(`${env.fdDwAttime}/s1.json`, txtSame, 'utf8')
            }
            return _.cloneDeep(download)
        })

        let funGetCurrent = _.get(opt, 'funGetCurrent', async() => {
            return readItems(env.fdDwCurrent)
        })

        //calls, 各項處理函數之呼叫紀錄
        let calls = []
        let gen = (mode) => {
            return async(v) => {
                let id = v[keyId]
                calls.push(`${mode}:${id}`)
                let hook = _.get(opt, `hook.${mode}`)
                if (_.isFunction(hook)) {
                    await hook(v)
                }
                if (_.includes(fails[mode], id)) {
                    throw new Error(`mock fail ${mode}`)
                }
            }
        }

        //funBeforeEnd, 記錄所收引數與呼叫當下fdDwCurrent之內容
        let argsBeforeEnd = []
        let snapAtBeforeEnd = null
        let funBeforeEnd = async(...args) => {
            argsBeforeEnd.push(_.cloneDeep(args))
            snapAtBeforeEnd = snap(env.fdDwCurrent)
        }

        let msChange = []
        let msWarn = []
        let msError = []
        let srLog = _.get(opt, 'srLog', {
            info: () => {},
            warn: (o) => {
                msWarn.push(_.cloneDeep(o))
            },
            error: (o) => {
                msError.push(_.cloneDeep(o))
            },
        })

        let optBdr = {
            keyId,
            fdTagRemove: env.fdTagRemove,
            fdDwAttime: env.fdDwAttime,
            fdDwCurrent: env.fdDwCurrent,
            fdTaskCpActualSrc: env.fdTaskCpActualSrc,
            fdTaskCpSrc: env.fdTaskCpSrc,
            srLog,
            useShowLog: _.get(opt, 'useShowLog', false),
            funDownload,
            funGetCurrent,
            funAdd: gen('add'),
            funModify: gen('modify'),
            funRemove: gen('remove'),
            funAfterStart: _.get(opt, 'funAfterStart'),
            funBeforeEnd: _.get(opt, 'funBeforeEnd', funBeforeEnd),
            timeToleranceRemove: _.get(opt, 'timeToleranceRemove', 0),
        }

        let pm = w.genPm()
        let ev = await WDwdataBuilder(optBdr)
        let hookEv = _.get(opt, 'hookEv')
        if (_.isFunction(hookEv)) {
            hookEv(ev)
        }
        ev.on('change', (msg) => {
            msChange.push(_.cloneDeep(msg))
        })
        ev.on('end', (res) => {
            pm.resolve(_.cloneDeep(res))
        })
        let resEnd = await pm

        return {
            calls,
            resEnd,
            argsBeforeEnd,
            snapAtBeforeEnd,
            msChange,
            msWarn,
            msError,
            snapCur: snap(env.fdDwCurrent),
        }
    }

    //warnsMove, 取出搬移階段之warn紀錄
    let warnsMove = (ms) => {
        return _.filter(ms, (v) => {
            return v.event === 'move-data-to-current'
        })
    }

    //runBase, 以預置之前次數據執行一輪, 回傳執行結果與執行前之fdDwCurrent內容
    let runBase = async(tag, opt = {}) => {
        let env = getEnv(tag)
        putCurrent(env)
        let snapBefore = snap(env.fdDwCurrent)
        let r = await run(env, opt)
        return { env, snapBefore, ...r }
    }

    it('比對出之項全部成功時, fdDwAttime完全同步至fdDwCurrent(含相同項之檔案與非逐項之檔案)', async function() {
        let env = getEnv('allOk')
        putCurrent(env)
        fs.writeFileSync(`${env.fdDwCurrent}/stale.txt`, 'stale', 'utf8')
        let funDownload = async() => {
            w.fsCleanFolder(env.fdDwAttime)
            _.each(itemsDw, (v) => {
                writeItem(env.fdDwAttime, v)
            })
            fs.writeFileSync(`${env.fdDwAttime}/s1.json`, txtSame, 'utf8')
            fs.writeFileSync(`${env.fdDwAttime}/meta.txt`, 'meta', 'utf8')
            return _.cloneDeep(itemsDw)
        }
        let r = await run(env, { funDownload })
        let rr = { ...toFiles(itemsDw), 's1.json': txtSame, 'meta.txt': 'meta' }
        assert.strict.deepEqual(r.snapCur, rr)
        assert.strict.deepEqual(r.resEnd.failed, [])
        assert.strict.deepEqual(warnsMove(r.msWarn), [])
    })

    it('新增: 失敗項不出現於fdDwCurrent, 成功項以本輪內容進入', async function() {
        let r = await runBase('addFail', { failAdd: ['a1'] })
        let rr = {
            ...toFiles([neu('a2'), neu('m1'), neu('m2'), old('s1')]),
        }
        assert.strict.deepEqual(r.snapCur, rr)
        assert.strict.deepEqual(r.resEnd.failed, [{ id: 'a1', mode: 'add', event: 'proc-add-callfun-add', msg: 'funAdd failed' }])
    })

    it('變更: 失敗項保留前次版本, 成功項以本輪內容覆蓋', async function() {
        let r = await runBase('modifyFail', { failModify: ['m1'] })
        let rr = toFiles([neu('a1'), neu('a2'), old('m1'), neu('m2'), old('s1')])
        assert.strict.deepEqual(r.snapCur, rr)
    })

    it('刪除: 失敗項不刪除, 成功項自fdDwCurrent刪除', async function() {
        let r = await runBase('removeFail', { failRemove: ['r1'] })
        let rr = toFiles([neu('a1'), neu('a2'), neu('m1'), neu('m2'), old('r1'), old('s1')])
        assert.strict.deepEqual(r.snapCur, rr)
    })

    it('新增、變更、刪除各項成功與失敗之全部組合(2的6次方)', async function() {
        let ids = ['a1', 'a2', 'm1', 'm2', 'r1', 'r2']
        for (let mask = 0; mask < 64; mask++) {
            let fail = _.filter(ids, (id, i) => {
                return (mask & (1 << i)) !== 0
            })
            let r = await runBase(`combo${mask}`, {
                failAdd: _.intersection(fail, ['a1', 'a2']),
                failModify: _.intersection(fail, ['m1', 'm2']),
                failRemove: _.intersection(fail, ['r1', 'r2']),
            })
            //rr, 失敗之新增不出現、失敗之變更保留舊版、失敗之刪除保留; 相同項僅於全部成功時隨完全同步更新檔案
            let rr = toFiles(_.compact([
                _.includes(fail, 'a1') ? null : neu('a1'),
                _.includes(fail, 'a2') ? null : neu('a2'),
                _.includes(fail, 'm1') ? old('m1') : neu('m1'),
                _.includes(fail, 'm2') ? old('m2') : neu('m2'),
                _.includes(fail, 'r1') ? old('r1') : null,
                _.includes(fail, 'r2') ? old('r2') : null,
                old('s1'),
            ]))
            if (mask === 0) {
                rr['s1.json'] = txtSame
            }
            assert.strict.deepEqual(r.snapCur, rr, `mask=${mask}`)
            assert.strict.deepEqual(_.sortBy(_.map(r.resEnd.failed, 'id')), fail, `mask=${mask}`)
        }
    })

    it('全部失敗時, fdDwCurrent與前次逐位相同', async function() {
        let r = await runBase('allFail', { failAdd: ['a1', 'a2'], failModify: ['m1', 'm2'], failRemove: ['r1', 'r2'] })
        assert.strict.deepEqual(r.snapCur, r.snapBefore)
        assert.strict.equal(r.resEnd.failed.length, 6)
    })

    it('funBeforeEnd收到本輪結果, 且被呼叫時fdDwCurrent已更新完畢, end事件亦收到同內容', async function() {
        let r = await runBase('beforeEndRes', { failAdd: ['a1'], failRemove: ['r2'] })
        let rr = {
            success: { add: ['a2'], modify: ['m1', 'm2'], remove: ['r1'] },
            failed: [
                { id: 'r2', mode: 'remove', event: 'proc-remove-callfun-remove', msg: 'funRemove failed' },
                { id: 'a1', mode: 'add', event: 'proc-add-callfun-add', msg: 'funAdd failed' },
            ],
            msgCancel: '',
            compare: { numRemove: 2, numAdd: 2, numModify: 2, numSame: 1 },
        }
        assert.strict.deepEqual(r.argsBeforeEnd, [[rr]])
        assert.strict.deepEqual(r.resEnd, rr)
        assert.strict.deepEqual(r.snapAtBeforeEnd, toFiles([neu('a2'), neu('m1'), neu('m2'), old('r2'), old('s1')]))
        assert.strict.deepEqual(r.snapAtBeforeEnd, r.snapCur)
    })

    it('全部成功時funBeforeEnd亦收到本輪結果', async function() {
        let r = await runBase('beforeEndOk')
        let rr = {
            success: { add: ['a1', 'a2'], modify: ['m1', 'm2'], remove: ['r1', 'r2'] },
            failed: [],
            msgCancel: '',
            compare: { numRemove: 2, numAdd: 2, numModify: 2, numSame: 1 },
        }
        assert.strict.deepEqual(r.argsBeforeEnd, [[rr]])
        assert.strict.deepEqual(r.snapAtBeforeEnd, r.snapCur)
    })

    //casesCancel, 本輪取消之各種情況, 皆先於fdDwAttime寫入與前次不同之內容
    let writeDw = (env, items) => {
        w.fsCleanFolder(env.fdDwAttime)
        _.each(items, (v) => {
            writeItem(env.fdDwAttime, v)
        })
    }
    let casesCancel = [
        {
            name: 'funAfterStart拋錯',
            msgCancel: 'error at proc-callfun-afterStart',
            opt: (env) => {
                writeDw(env, [neu('a1')])
                return {
                    funAfterStart: async() => {
                        throw new Error('mock afterStart')
                    },
                }
            },
        },
        {
            name: 'funDownload寫入部分檔案後拋錯',
            msgCancel: 'error at proc-callfun-download',
            opt: (env) => {
                return {
                    funDownload: async() => {
                        writeDw(env, [neu('a1'), neu('m1')])
                        throw new Error('mock download')
                    },
                }
            },
        },
        {
            name: 'funDownload回傳非陣列',
            msgCancel: 'error at proc-callfun-download',
            opt: (env) => {
                return {
                    funDownload: async() => {
                        writeDw(env, [neu('a1'), neu('m1')])
                        return null
                    },
                }
            },
        },
        {
            name: '無數據(funDownload回傳空陣列, fdDwAttime為空)',
            msgCancel: 'no data',
            opt: (env) => {
                return {
                    funDownload: async() => {
                        writeDw(env, [])
                        return []
                    },
                }
            },
        },
        {
            name: 'funGetCurrent拋錯',
            msgCancel: 'error at proc-callfun-getCurrent',
            opt: () => {
                return {
                    funGetCurrent: async() => {
                        throw new Error('mock getCurrent')
                    },
                }
            },
        },
        {
            name: '比對拋錯(下載數據之主鍵重複)',
            msgCancel: 'error at proc-compare',
            opt: () => {
                return {
                    download: [neu('a1'), neu('a1')],
                }
            },
        },
        {
            name: '無差異(fdDwAttime另有檔案且相同項之檔案文字不同)',
            msgCancel: 'no difference',
            compare: { numRemove: 0, numAdd: 0, numModify: 0, numSame: 5 }, //比對已完成
            opt: (env) => {
                return {
                    funDownload: async() => {
                        writeDw(env, itemsCur)
                        fs.writeFileSync(`${env.fdDwAttime}/s1.json`, txtSame, 'utf8')
                        fs.writeFileSync(`${env.fdDwAttime}/meta.txt`, 'meta', 'utf8')
                        return _.cloneDeep(itemsCur)
                    },
                }
            },
        },
    ]
    _.each(casesCancel, (c, k) => {
        it(`本輪取消時不同步: ${c.name}`, async function() {
            let env = getEnv(`cancel${k}`)
            putCurrent(env)
            let snapBefore = snap(env.fdDwCurrent)
            let r = await run(env, c.opt(env))
            assert.strict.deepEqual(r.snapCur, snapBefore)
            assert.strict.deepEqual(r.calls, [])
            assert.strict.deepEqual(r.argsBeforeEnd, [[{
                success: { add: [], modify: [], remove: [] },
                failed: [],
                msgCancel: c.msgCancel,
                compare: _.get(c, 'compare', null), //本輪未完成比對者為null
            }]])
        })
    })

    it('下輪重試: 失敗項下輪仍比對出差異, 修好後同步, 其後無差異', async function() {
        let env = getEnv('retry')
        putCurrent(env)
        let fail = { failAdd: ['a1'], failModify: ['m1'], failRemove: ['r1'] }

        //第1輪, 各一項失敗
        let r1 = await run(env, fail)
        assert.strict.deepEqual(r1.calls, ['remove:r1', 'remove:r2', 'add:a1', 'add:a2', 'modify:m1', 'modify:m2'])

        //第2輪, 仍失敗: 僅前次失敗之項再被處理
        let r2 = await run(env, fail)
        assert.strict.deepEqual(r2.calls, ['remove:r1', 'add:a1', 'modify:m1'])
        assert.strict.deepEqual(r2.snapCur, toFiles([neu('a2'), old('m1'), neu('m2'), old('r1'), old('s1')]))

        //第3輪, 修好: 三項重試成功, 本輪全部成功故完全同步
        let r3 = await run(env)
        assert.strict.deepEqual(r3.calls, ['remove:r1', 'add:a1', 'modify:m1'])
        assert.strict.deepEqual(r3.snapCur, { ...toFiles(itemsDw), 's1.json': txtSame })

        //第4輪, 無差異
        let r4 = await run(env)
        assert.strict.deepEqual(r4.calls, [])
        assert.strict.deepEqual(r4.resEnd.msgCancel, 'no difference')
        assert.strict.deepEqual(r4.snapCur, r3.snapCur)
    })

    it('逐項處理中途中止(msgCancel為空而有未處理之項)時, 僅成功項進fdDwCurrent, 未處理之項維持前次', async function() {
        let env = getEnv('unprocessed')
        putCurrent(env)

        //bad, 主鍵可讀取2次(取得下載數據後判定主鍵值1次, 比對時1次), 逐項處理讀取時拋錯, 使其後之項未被處理
        let n = 0
        let bad = { ver: '2', note: 'new-aBad' }
        Object.defineProperty(bad, 'id', {
            enumerable: true,
            get: () => {
                n++
                if (n > 2) {
                    throw new Error('mock getter')
                }
                return 'aBad'
            },
        })
        let funDownload = async() => {
            writeDw(env, [neu('a1'), neu('aBad'), neu('a3'), neu('m1'), neu('m2'), old('s1')])
            return [neu('a1'), bad, neu('a3'), neu('m1'), neu('m2'), old('s1')]
        }
        let r = await run(env, { funDownload })

        assert.strict.deepEqual(r.resEnd, {
            success: { add: ['a1'], modify: [], remove: ['r1', 'r2'] },
            failed: [],
            msgCancel: '',
            compare: { numRemove: 2, numAdd: 3, numModify: 2, numSame: 1 },
        })
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), old('m1'), old('m2'), old('s1')]))
    })

    //比對未完成之輪不得搬移任何項, 不論排程器如何表示該輪之結束: w-data-scheduler 1.0.104以前於比對階段輸出console拋錯時msgCancel為空, 其後之版本隔離console而msgCancel為取消訊息, 故不斷言msgCancel
    it('比對拋錯且console拋錯時, fdDwCurrent不變', async function() {
        let env = getEnv('noCompare')
        putCurrent(env)
        let snapBefore = snap(env.fdDwCurrent)
        //bad, 主鍵讀取即拋錯, 使比對階段拋錯
        let bad = { ver: '2', note: 'new-bad' }
        Object.defineProperty(bad, 'id', {
            enumerable: true,
            get: () => {
                throw new Error('mock getter')
            },
        })
        let funDownload = async() => {
            writeDw(env, [neu('a1'), neu('m1'), neu('m2'), old('s1')])
            return [bad]
        }
        let consoleLogOri = console.log
        console.log = () => {
            throw new Error('mock console.log')
        }
        let r = null
        try {
            r = await run(env, { funDownload, useShowLog: true })
        }
        finally {
            console.log = consoleLogOri
        }
        assert.strict.deepEqual(r.resEnd.success, { add: [], modify: [], remove: [] })
        assert.strict.deepEqual(r.resEnd.failed, [])
        assert.strict.deepEqual(r.snapCur, snapBefore)
    })

    it('呼叫端移除change監聽後, 仍僅依本輪結果搬移成功項', async function() {
        let env = getEnv('noListener')
        putCurrent(env)
        let r = await run(env, {
            failModify: ['m1'],
            hookEv: (ev) => {
                ev.removeAllListeners('change')
            },
        })
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), old('m1'), neu('m2'), old('s1')]))
    })

    //以下為完成判定所需之比對項數(sgud/rule R-DW-01 ②): 不受使用端對回傳物件之監聽函數與對紀錄物件之改動影響, 全部成功之輪仍完全同步

    //runAllDone, 全部成功之一輪, 前次另有非逐項之檔案, 本輪下載夾另有非逐項之檔案; 完全同步時前者移除、後者進入且相同項s1之檔案文字為本輪者
    let runAllDone = async(tag, opt) => {
        let env = getEnv(tag)
        putCurrent(env)
        fs.writeFileSync(`${env.fdDwCurrent}/stale.txt`, 'stale', 'utf8')
        let r = await run(env, {
            hook: {
                add: async() => {
                    fs.writeFileSync(`${env.fdDwAttime}/meta.txt`, 'meta', 'utf8')
                },
            },
            ...opt,
        })
        assert.strict.deepEqual(r.resEnd.success, { add: ['a1', 'a2'], modify: ['m1', 'm2'], remove: ['r1', 'r2'] })
        return r
    }
    let filesAllDone = { ...toFiles([neu('a1'), neu('a2'), neu('m1'), neu('m2')]), 's1.json': txtSame, 'meta.txt': 'meta' }

    _.each([['change之', 'change'], ['全部', undefined]], ([name, evName]) => {
        it(`呼叫端移除回傳物件上${name}監聽函數後, 全部成功之輪仍完全同步`, async function() {
            let r = await runAllDone(`noListenerAllDone_${evName}`, {
                hookEv: (ev) => {
                    ev.removeAllListeners(evName)
                },
            })
            assert.strict.deepEqual(r.snapCur, filesAllDone)
        })
    })

    it('srLog.info改動所收之比對紀錄時, 全部成功之輪仍完全同步', async function() {
        let n = 0
        let r = await runAllDone('infoMutate', {
            srLog: {
                info: (o) => {
                    if (o.event === 'proc-compare' && o.msg === 'done') {
                        n++
                        o.numAdd = 99
                    }
                },
            },
        })
        assert.strict.equal(n, 1)
        assert.strict.deepEqual(r.snapCur, filesAllDone)
    })

    it('刪除防抖(timeToleranceRemove>0): 成功之刪除項自fdDwCurrent刪除, 失敗者保留', async function() {
        let r = await runBase('debounce', { timeToleranceRemove: 600000, failRemove: ['r1'] })
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), neu('m1'), neu('m2'), old('r1'), old('s1')]))
        assert.strict.deepEqual(r.resEnd.success.remove, ['r2'])
    })

    it('刪除防抖(timeToleranceRemove>0)且全部成功時完全同步', async function() {
        let r = await runBase('debounceOk', { timeToleranceRemove: 600000 })
        assert.strict.deepEqual(r.snapCur, { ...toFiles(itemsDw), 's1.json': txtSame })
    })

    it('主鍵為有限數字且使用自訂keyId時, 依<主鍵值>.json搬移', async function() {
        let env = getEnv('numKey')
        let it0 = (no, ver) => {
            return { no, note: `${ver}-${no}` }
        }
        putCurrent(env, [it0(7, 'old'), it0(8, 'old'), it0(9, 'old')], 'no')
        let r = await run(env, {
            keyId: 'no',
            download: [it0(7, 'new'), it0(9, 'old'), it0(10, 'new'), it0(11, 'new')],
            failModify: [7],
            failAdd: [11],
        })
        assert.strict.deepEqual(r.snapCur, toFiles([it0(7, 'old'), it0(9, 'old'), it0(10, 'new')], 'no'))
        assert.strict.deepEqual(r.resEnd.success, { add: [10], modify: [], remove: [8] })
    })

    it('非逐項存放(整批單檔)之數據: 有失敗時fdDwCurrent不變並發出warn, 全部成功之輪才完全同步', async function() {
        let env = getEnv('bulk')
        let writeBulk = (fd, items) => {
            fs.writeFileSync(`${fd}/items.json`, JSON.stringify(items), 'utf8')
        }
        writeBulk(env.fdDwCurrent, itemsCur)
        let snapBefore = snap(env.fdDwCurrent)
        let funDownload = async() => {
            w.fsCleanFolder(env.fdDwAttime)
            writeBulk(env.fdDwAttime, itemsDw)
            return _.cloneDeep(itemsDw)
        }
        let funGetCurrent = async() => {
            return JSON.parse(fs.readFileSync(`${env.fdDwCurrent}/items.json`, 'utf8'))
        }

        //第1輪, a1失敗: 其餘5項成功但無逐項之檔案
        let r1 = await run(env, { funDownload, funGetCurrent, failAdd: ['a1'] })
        assert.strict.deepEqual(r1.snapCur, snapBefore)
        let warn = { event: 'move-data-to-current', num: 5, msg: 'data files of some processed items not found, not moved' }
        assert.strict.deepEqual(warnsMove(r1.msWarn), [warn])
        assert.strict.deepEqual(warnsMove(r1.msChange), [{ type: 'warn', ...warn }])

        //第2輪, 全部重新處理並成功
        let r2 = await run(env, { funDownload, funGetCurrent })
        assert.strict.deepEqual(r2.calls, ['remove:r1', 'remove:r2', 'add:a1', 'add:a2', 'modify:m1', 'modify:m2'])
        assert.strict.deepEqual(r2.snapCur, { 'items.json': JSON.stringify(itemsDw) })
        assert.strict.deepEqual(warnsMove(r2.msWarn), [])
    })

    it('部分成功項缺少本輪檔案時, 其餘成功項照常搬移並發出warn', async function() {
        let env = getEnv('missing')
        putCurrent(env)
        let funDownload = async() => {
            writeDw(env, [neu('a1'), neu('m1'), neu('m2'), old('s1')]) //a2未寫檔
            return _.cloneDeep(itemsDw)
        }
        let r = await run(env, { funDownload, failModify: ['m2'] })
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('m1'), old('m2'), old('s1')]))
        assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [1])
    })

    it('可逐項對應之數據於有失敗項之輪不發出搬移warn', async function() {
        let r = await runBase('noWarn', { failAdd: ['a1'] })
        assert.strict.deepEqual(warnsMove(r.msWarn), [])
        assert.strict.deepEqual(warnsMove(r.msChange), [])
    })

    it('搬移之warn通道拋錯時, funBeforeEnd仍被呼叫', async function() {
        let env = getEnv('warnThrow')
        putCurrent(env)
        let funDownload = async() => {
            writeDw(env, [neu('a1'), neu('m1'), neu('m2'), old('s1')]) //a2未寫檔
            return _.cloneDeep(itemsDw)
        }
        let srLog = {
            warn: () => {
                throw new Error('mock srLog.warn')
            },
        }
        let r = await run(env, { funDownload, failModify: ['m2'], srLog })
        assert.strict.equal(r.argsBeforeEnd.length, 1)
    })

    it('主鍵僅改大小寫(舊主鍵刪除、新主鍵新增)且有失敗項時, 先刪除再搬入, 新主鍵之數據檔保留', async function() {
        let env = getEnv('idCase')
        putCurrent(env, [old('Key')])
        let r = await run(env, { download: [neu('key'), neu('aFail')], failAdd: ['aFail'] })
        assert.strict.deepEqual(r.resEnd.success, { add: ['key'], modify: [], remove: ['Key'] })
        assert.strict.deepEqual(_.values(r.snapCur), [JSON.stringify(neu('key'))]) //不分大小寫之檔案系統上兩主鍵為同一檔名
    })

    //idsFailed, 本輪failed各項之主鍵值; msgIdName, 主鍵值不能作檔名或與較前之項僅大小寫不同者之固定訊息(sgud/rule R-DW-07)
    let idsFailed = (r) => {
        return _.map(r.resEnd.failed, 'id')
    }
    let msgIdName = 'invalid primary key value: must be a single file or folder name'

    //errsItem, 取出新增與變更階段之error事件, 各為[事件, 主鍵值, 訊息]
    let errsItem = (ms) => {
        let vs = _.filter(ms, (v) => {
            return v.type === 'error' && (v.event === 'proc-add-callfun-add' || v.event === 'proc-diff-callfun-modify')
        })
        return _.map(vs, (v) => [v.event, v.id, v.msg])
    }

    it('主鍵含路徑分隔字元之新增項列failed, 刪除項照常呼叫, 皆不依其路徑搬移或刪除, 不觸及fdDwAttime與fdDwCurrent以外之檔案', async function() {
        let env = getEnv('idPath', { fdAttimeSub: 'a/dwAttime', fdCurrentSub: 'b/dwCurrent' })
        let seps = ['/']
        if (process.platform === 'win32') {
            seps.push('\\')
        }
        let idsOut = _.map(seps, (sep, i) => {
            return `..${sep}outside${i}`
        })
        let idsVictim = _.map(seps, (sep, i) => {
            return `..${sep}victim${i}`
        })
        _.each(seps, (sep, i) => {
            fs.writeFileSync(`${env.fd}/b/victim${i}.json`, `victim${i}`, 'utf8')
        })
        let funDownload = async() => {
            _.each(seps, (sep, i) => {
                fs.writeFileSync(`${env.fd}/a/outside${i}.json`, `outside${i}`, 'utf8')
            })
            return [..._.map(idsOut, neu), neu('aFail')]
        }
        let funGetCurrent = async() => {
            return _.map(idsVictim, old)
        }
        let r = await run(env, { funDownload, funGetCurrent, failAdd: ['aFail'] })
        let rr = {}
        _.each(seps, (sep, i) => {
            rr[`victim${i}.json`] = `victim${i}`
        })
        assert.strict.deepEqual(snap(`${env.fd}/b`), rr)
        assert.strict.deepEqual(r.resEnd.success, { add: [], modify: [], remove: idsVictim })
        assert.strict.deepEqual(idsFailed(r), [...idsOut, 'aFail'])
        assert.strict.deepEqual(r.calls, [..._.map(idsVictim, (id) => `remove:${id}`), 'add:aFail'])
        assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [seps.length]) //只含刪除項
    })

    //以下為<主鍵值>.json之檔名與路徑判定(sgud/rule R-DW-05): isFileName(各平台皆用Windows之規則並拒保留裝置名)與isPathInside, 不合者不讀寫刪任何以其組出之路徑

    //spyFs, 暫時包裝fs之各路徑函數並記錄傳入之字串, 目標路徑經block判定者拋錯而不執行
    let spyFs = ({ block = () => false } = {}) => {
        let names = ['lstatSync', 'statSync', 'existsSync', 'openSync', 'readFileSync', 'writeFileSync', 'unlinkSync', 'copyFileSync', 'createReadStream', 'createWriteStream', 'renameSync', 'rmSync']
        let ori = {}
        let paths = []
        _.each(names, (n) => {
            ori[n] = fs[n]
            fs[n] = (...args) => {
                let ps = _.filter(args.slice(0, 2), _.isString)
                paths.push(...ps)
                if (_.some(ps, block)) {
                    throw Object.assign(new Error(`blocked ${n}`), { code: 'EPERM' })
                }
                return ori[n](...args)
            }
        })
        return {
            paths,
            restore: () => {
                Object.assign(fs, ori)
            },
        }
    }

    //withPlatform, 暫時以指定值取代process.platform(isFileName未給platform時於呼叫當下依此決定規則), 結束後還原
    let withPlatform = async(platform, f) => {
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        Object.defineProperty(process, 'platform', { ...desc, value: platform })
        try {
            return await f()
        }
        finally {
            Object.defineProperty(process, 'platform', desc)
        }
    }

    //chsWin, Windows檔名不允許之字元與冒號; chsSep, 路徑分隔字元; 兩者於各平台皆拒收
    let chsWin = ['<', '>', ':', '"', '|', '?', '*', '\u0001', '\u001f']
    let chsSep = ['/', '\\']

    //runNames, 新增、變更、刪除三類各含一般項與帶上列字元之項, 另一項新增失敗使本輪走逐項搬移; 帶字元之項不寫數據檔
    let runNames = async(tag, platform) => {
        let env = getEnv(tag)
        putCurrent(env, [old('m1'), old('r1'), old('s1')])
        let chs = [...chsWin, ...chsSep]
        let idsAdd = _.map(chs, (c, i) => `a${i}${c}z`)
        let idsMod = _.map(chs, (c, i) => `m${i}${c}z`)
        let idsRem = _.map(chs, (c, i) => `r${i}${c}z`)
        let download = [neu('a1'), neu('m1'), old('s1'), neu('aFail'), ..._.map(idsAdd, neu), ..._.map(idsMod, neu)]
        let funDownload = async() => {
            w.fsCleanFolder(env.fdDwAttime)
            _.each([neu('a1'), neu('m1'), old('s1')], (v) => {
                writeItem(env.fdDwAttime, v)
            })
            return _.cloneDeep(download)
        }
        let funGetCurrent = async() => {
            return [old('m1'), old('r1'), old('s1'), ..._.map(idsMod, old), ..._.map(idsRem, old)]
        }
        let spy = spyFs()
        let r = null
        try {
            r = await withPlatform(platform, () => {
                return run(env, { funDownload, funGetCurrent, failAdd: ['aFail'] })
            })
        }
        finally {
            spy.restore()
        }
        //accessed, 本輪是否以該主鍵值之數據檔路徑呼叫過fs
        let accessed = (fd, id) => {
            return _.some(spy.paths, (p) => p.endsWith(`${fd}/${id}.json`))
        }
        return { env, r, chs, idsAdd, idsMod, idsRem, accessed }
    }

    //chkRoundNames, 本輪不取消、他項照常搬移; 帶字元之新增與變更項不呼叫使用端函數而列failed, 刪除項照常呼叫、照列success(僅不搬移)並計入warn之num
    let chkRoundNames = ({ r, idsAdd, idsMod, idsRem, chs }) => {
        assert.strict.equal(r.resEnd.msgCancel, '')
        assert.strict.deepEqual(_.sortBy(idsFailed(r)), _.sortBy(['aFail', ...idsAdd, ...idsMod]))
        assert.strict.deepEqual(_.sortBy(r.calls), _.sortBy(['add:a1', 'add:aFail', 'modify:m1', 'remove:r1', ..._.map(idsRem, (id) => `remove:${id}`)]))
        assert.strict.deepEqual(r.resEnd.success.add, ['a1'])
        assert.strict.deepEqual(r.resEnd.success.modify, ['m1'])
        assert.strict.deepEqual(_.sortBy(r.resEnd.success.remove), _.sortBy(['r1', ...idsRem]))
        assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [chs.length])
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('m1'), old('s1')]))
        assert.strict.deepEqual(beforeEndErrors(r.msChange), [])
        assert.strict.equal(r.argsBeforeEnd.length, 1)
    }

    //同一份數據於各平台之結果須相同, 故以兩種平台值各跑一次
    _.each(['win32', 'linux'], (platform) => {

        it(`平台為${platform}: 主鍵值帶冒號、< > " | ? *、控制字元或路徑分隔字元之項不讀寫刪其數據檔路徑, 本輪不取消且他項照常`, async function() {
            let o = await runNames(`names-${platform}`, platform)
            chkRoundNames(o)
            _.each(o.chs, (c, i) => {
                let tag = JSON.stringify(c)
                assert.ok(!o.accessed('dwAttime', o.idsAdd[i]), `add ${tag}`)
                assert.ok(!o.accessed('dwAttime', o.idsMod[i]), `modify attime ${tag}`)
                assert.ok(!o.accessed('dwCurrent', o.idsMod[i]), `modify current ${tag}`)
                assert.ok(!o.accessed('dwCurrent', o.idsRem[i]), `remove ${tag}`)
            })
        })

        it(`平台為${platform}: 主鍵值為Windows之保留裝置名者同樣不讀寫刪其數據檔路徑`, async function() {
            let env = getEnv(`namesDevice-${platform}`)
            let spy = spyFs()
            let r = null
            try {
                r = await withPlatform(platform, () => {
                    return run(env, {
                        download: [neu('a1'), neu('CON'), neu('aFail')],
                        funDownload: async() => {
                            w.fsCleanFolder(env.fdDwAttime)
                            writeItem(env.fdDwAttime, neu('a1'))
                            return [neu('a1'), neu('CON'), neu('aFail')]
                        },
                        funGetCurrent: async() => {
                            return [old('nul')] //只列為刪除項且不建檔
                        },
                        failAdd: ['aFail'],
                    })
                })
            }
            finally {
                spy.restore()
            }
            assert.ok(!_.some(spy.paths, (p) => p.endsWith('/nul.json') || p.endsWith('/CON.json')), 'device name accessed')
            assert.strict.deepEqual(r.resEnd.success, { add: ['a1'], modify: [], remove: ['nul'] })
            assert.strict.deepEqual(idsFailed(r), ['CON', 'aFail'])
            assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [1])
            assert.strict.deepEqual(r.snapCur, toFiles([neu('a1')]))
        })

    })

    //以下為階段函數回傳thenable(非原生Promise)者(JSDoc: 皆等待其完成)

    //later, 於ms毫秒後以f之結果完成之thenable物件
    let later = (f) => {
        return {
            then: (resolve, reject) => {
                setTimeout(() => {
                    try {
                        resolve(f())
                    }
                    catch (err) {
                        reject(err)
                    }
                }, 30)
            },
        }
    }

    it('funAfterStart與funBeforeEnd回傳thenable時, 等待其完成才進下一階段', async function() {
        let env = getEnv('thenable')
        putCurrent(env)
        let order = []
        let r = await run(env, {
            funAfterStart: () => later(() => order.push('afterStart done')),
            funBeforeEnd: () => later(() => order.push('beforeEnd done')),
            hookEv: (ev) => {
                ev.on('change', (m) => {
                    if (m.event === 'proc-callfun-download' && m.msg === 'start...') {
                        order.push('download')
                    }
                    if (m.event === 'end') {
                        order.push('end')
                    }
                })
            },
        })
        assert.strict.equal(r.resEnd.msgCancel, '')
        assert.strict.deepEqual(order, ['afterStart done', 'download', 'beforeEnd done', 'end'])
    })

    it('funAfterStart回傳之thenable被reject時本輪取消, funBeforeEnd回傳者被reject時記為該階段之error', async function() {
        let env = getEnv('thenableReject')
        putCurrent(env)
        let snapBefore = snap(env.fdDwCurrent)
        let bad = () => later(() => {
            throw new Error('mock thenable')
        })
        let r1 = await run(env, { funAfterStart: bad })
        assert.strict.equal(r1.resEnd.msgCancel, 'error at proc-callfun-afterStart')
        assert.strict.deepEqual(r1.snapCur, snapBefore)
        let r2 = await run(env, { funBeforeEnd: bad })
        assert.strict.equal(beforeEndErrors(r2.msChange).length, 1)
        assert.strict.deepEqual(r2.snapCur, { ...toFiles(itemsDw), 's1.json': txtSame }) //契約: 呼叫funBeforeEnd時fdDwCurrent已更新完畢
    })

    it('一般主鍵值(含空白、非ASCII、符號、數字、中間或開頭有「.」者)之數據檔照常搬移與刪除', async function() {
        let env = getEnv('namesOk')
        let ids = ['.x', 'x..y', 'a b', '中文', 'a(1)\'#%&;=,+@!~^`$[]{}', 123]
        let itemsOld = _.map(ids, (id) => old(id))
        putCurrent(env, [old('rm .x'), ...itemsOld])
        let download = [..._.map(ids, (id) => neu(id)), neu('add 加.x'), neu('aFail')]
        let r = await run(env, { download, failAdd: ['aFail'] })
        assert.strict.deepEqual(warnsMove(r.msWarn), [])
        assert.strict.deepEqual(r.snapCur, toFiles([..._.map(ids, (id) => neu(id)), neu('add 加.x')]))
        assert.strict.equal(r.argsBeforeEnd.length, 1)
    })

    //以下為主鍵值不能作檔名或資料夾名、或與較前之項僅大小寫不同者(sgud/rule R-DW-07): 新增與變更項不呼叫使用端函數而列failed, 刪除項照常; 內容未變者不列failed且其數據檔保留

    //idsBad, 不能作單一檔名或資料夾名之主鍵值, 或其<主鍵值>.json逾255字元者; file: 該項之<主鍵值>.json本身寫得出且不致影響他檔
    let idsBad = [
        { id: 'a.', file: true },
        { id: 'a ', file: true },
        { id: '.', file: true },
        { id: '..', file: true },
        { id: 'CON', file: false },
        { id: 'nul.txt', file: false },
        { id: 'x/y', file: false },
        { id: 'x\\y', file: false },
        { id: 'x:y', file: false },
        { id: 'x|y', file: false },
        { id: 'L'.repeat(251), file: false },
    ]

    //genDownloadBad, 清空fdDwAttime後寫入files各項, 回傳items
    let genDownloadBad = (env, items, files, keyId = 'id') => {
        return async() => {
            w.fsCleanFolder(env.fdDwAttime)
            _.each(files, (v) => {
                writeItem(env.fdDwAttime, v, keyId)
            })
            return _.cloneDeep(items)
        }
    }

    _.each(['win32', 'linux'], (platform) => {
        it(`平台為${platform}: 主鍵值不能作檔名或資料夾名之新增與變更項不呼叫使用端函數, 以固定訊息列failed且每輪重試, 不進fdDwCurrent; 他項照常`, async function() {
            for (let [k, c] of idsBad.entries()) {
                for (let mode of ['add', 'modify']) {
                    let tag = `${mode} ${JSON.stringify(c.id.slice(0, 20))}`
                    let env = getEnv(`idBad-${platform}-${k}-${mode}`)
                    let itemsOld = mode === 'modify' ? [old(c.id)] : []
                    putCurrent(env, [old('m1'), old('r1'), ...(c.file ? itemsOld : [])])
                    let items = [neu('a1'), neu(c.id), neu('m1')]
                    let funDownload = genDownloadBad(env, items, c.file ? items : [neu('a1'), neu('m1')])
                    let funGetCurrent = async() => [...readItems(env.fdDwCurrent), ...(c.file ? [] : itemsOld)]
                    let snapRes = toFiles([neu('a1'), neu('m1'), ...(c.file ? itemsOld : [])])
                    let event = mode === 'add' ? 'proc-add-callfun-add' : 'proc-diff-callfun-modify'
                    let msg = mode === 'add' ? 'funAdd failed' : 'funModify failed'
                    let r1 = await withPlatform(platform, () => run(env, { funDownload, funGetCurrent }))
                    assert.strict.deepEqual(r1.calls, ['remove:r1', 'add:a1', 'modify:m1'], tag)
                    assert.strict.deepEqual(r1.resEnd.success, { add: ['a1'], modify: ['m1'], remove: ['r1'] }, tag)
                    assert.strict.deepEqual(r1.resEnd.failed, [{ id: c.id, mode, event, msg }], tag)
                    assert.strict.deepEqual(errsItem(r1.msChange), [[event, c.id, msgIdName]], tag)
                    assert.strict.deepEqual([r1.snapCur, warnsMove(r1.msWarn), beforeEndErrors(r1.msChange)], [snapRes, [], []], tag)
                    let r2 = await withPlatform(platform, () => run(env, { funDownload, funGetCurrent }))
                    assert.strict.deepEqual([r2.calls, idsFailed(r2), r2.snapCur], [[], [c.id], snapRes], tag)
                }
            }
        })
    })

    it('主鍵不是id時, 依所指定主鍵之值判定可否作檔名', async function() {
        let env = getEnv('idBadKey')
        let items = [{ id: 'a.', tag: 't1' }, { id: 't2', tag: 'b.' }]
        let r = await run(env, { keyId: 'tag', funGetCurrent: async() => [], funDownload: genDownloadBad(env, items, items, 'tag') })
        assert.strict.deepEqual([r.calls, idsFailed(r)], [['add:t1'], ['b.']])
        assert.strict.deepEqual(r.snapCur, toFiles([items[0]], 'tag'))
    })

    it('與清單內較前之項僅大小寫不同之新增與變更項, 不呼叫使用端函數而以固定訊息列failed, 較前之項照常; 次序由下載數據之次序決定', async function() {
        let env = getEnv('idCaseDup')
        putCurrent(env, [old('abc2')])
        //funDownload只寫較前之項之檔: 不分大小寫之檔案系統上, 後者之檔會覆寫前者
        let ids = ['Key', 'KEY', 'key', 'ABC2', 'abc2', '\u0391\u03a3', '\u03b1\u03c3', 'other']
        let items = _.map(ids, neu)
        let funDownload = genDownloadBad(env, items, _.map(['Key', 'ABC2', '\u0391\u03a3', 'other'], neu))
        let r = await run(env, { funDownload, funGetCurrent: null })
        assert.strict.deepEqual(r.calls, ['add:Key', 'add:ABC2', 'add:\u0391\u03a3', 'add:other'])
        assert.strict.deepEqual(idsFailed(r), ['KEY', 'key', '\u03b1\u03c3', 'abc2'])
        assert.strict.deepEqual(errsItem(r.msChange), [
            ['proc-add-callfun-add', 'KEY', msgIdName],
            ['proc-add-callfun-add', 'key', msgIdName],
            ['proc-add-callfun-add', '\u03b1\u03c3', msgIdName],
            ['proc-diff-callfun-modify', 'abc2', msgIdName],
        ])

        //其後各輪較前之項無差異, 較後之項仍列failed而不呼叫
        let r2 = await run(env, { funDownload, funGetCurrent: null })
        assert.strict.deepEqual(r2.calls, [])
        assert.strict.deepEqual(_.without(idsFailed(r2), 'abc2'), ['KEY', 'key', '\u03b1\u03c3'])

        //次序對調時, 改由在前者照常
        let env2 = getEnv('idCaseDup2')
        let r3 = await run(env2, { funDownload: genDownloadBad(env2, [neu('KEY'), neu('Key')], [neu('KEY')]) })
        assert.strict.deepEqual([r3.calls, idsFailed(r3)], [['add:KEY'], ['Key']])
        assert.strict.deepEqual(r3.snapCur, toFiles([neu('KEY')]))
    })

    it('僅大小寫不同之兩項, 較前者為新增而較後者為前次已有且內容未變時: 當輪較後者不列failed而其數據檔不保留, 次輪起每輪列failed', async function() {
        let env = getEnv('idCaseSame')
        putCurrent(env, [old('Abc')])
        let items = [neu('abc'), old('Abc')]
        let funDownload = genDownloadBad(env, items, [items[0]]) //依文件之要求不寫出較後者之檔
        let r1 = await run(env, { funDownload, funGetCurrent: null })
        assert.strict.deepEqual([r1.calls, idsFailed(r1), r1.snapCur], [['add:abc'], [], toFiles([neu('abc')])])
        for (let k of ['次輪', '第3輪']) {
            let r = await run(env, { funDownload, funGetCurrent: null })
            assert.strict.deepEqual([r.calls, idsFailed(r), r.snapCur], [[], ['Abc'], toFiles([neu('abc')])], k)
        }
    })

    it('同一主鍵值(含數字)於各輪重複出現時不視為僅大小寫不同: 判定只在一輪之清單內', async function() {
        let env = getEnv('idCaseRounds')
        let r1 = await run(env, { download: [neu('Key'), neu(5)] })
        assert.strict.deepEqual([r1.calls, idsFailed(r1)], [['add:Key', 'add:5'], []])
        w.fsCleanFolder(env.fdDwCurrent)
        let r2 = await run(env, { download: [neu('key'), neu(5)] })
        assert.strict.deepEqual([r2.calls, idsFailed(r2)], [['add:key', 'add:5'], []])
    })

    it('刪除項之主鍵值不能作檔名或資料夾名時照常呼叫funRemove; <主鍵值>.json可作檔名者, 全部成功與有失敗項之輪皆移除其數據檔', async function() {
        for (let failAdd of [[], ['a1']]) {
            let env = getEnv(`idBadRemove${failAdd.length}`)
            let items = [old('a.'), old('.'), old('s1')]
            putCurrent(env, items)
            let r = await run(env, { download: [old('s1'), neu('a1')], failAdd })
            assert.strict.deepEqual(r.calls, ['remove:.', 'remove:a.', 'add:a1'])
            assert.strict.deepEqual([r.resEnd.success.remove, idsFailed(r)], [['.', 'a.'], failAdd])
            assert.strict.deepEqual(_.keys(r.snapCur).sort(), failAdd.length > 0 ? ['s1.json'] : ['a1.json', 's1.json'])
            let r2 = await run(env, { download: [old('s1'), neu('a1')] })
            assert.strict.deepEqual(r2.calls, failAdd.length > 0 ? ['add:a1'] : [])
        }
    })

    it('清單含主鍵值不能作檔名而內容未變之項時, 該項不呼叫函數亦不列failed; 本輪他項雖全部成功亦只逐項搬移, 該項與清單以外之既有檔保留, 其後判為無差異', async function() {
        let env = getEnv('idBadSame')
        putCurrent(env, [old('a.'), old('m1'), old('r1'), old('s1')])
        fs.writeFileSync(`${env.fdDwCurrent}/meta.txt`, 'meta', 'utf8')
        let items = [old('a.'), neu('a1'), neu('m1'), old('s1')]
        //fdDwAttime不含a.之檔(改名存放或略過者), 完全同步會移除fdDwCurrent內之a..json而使下輪判為新增
        let funDownload = genDownloadBad(env, items, [neu('a1'), neu('m1'), old('s1')])
        let r = await run(env, { funDownload })
        assert.strict.deepEqual(r.calls, ['remove:r1', 'add:a1', 'modify:m1'])
        assert.strict.deepEqual([r.resEnd.failed, warnsMove(r.msWarn)], [[], []])
        assert.strict.deepEqual(r.snapCur, { ...toFiles([old('a.'), neu('a1'), neu('m1'), old('s1')]), 'meta.txt': 'meta' })
        let r2 = await run(env, { funDownload })
        assert.strict.deepEqual([r2.calls, r2.resEnd.msgCancel], [[], 'no difference'])
    })

    it('主鍵值讀取即拋錯、列不是物件、主鍵值無效或完全相同而重複者, 於取得下載數據後之判定不處置, 仍於比對階段取消本輪', async function() {
        let bad = { ver: '2' }
        Object.defineProperty(bad, 'id', {
            enumerable: true,
            get: () => {
                throw new Error('mock getter')
            },
        })
        //keyNoText, 主鍵值為不能轉為文字之物件
        let rows = { getter: bad, null: null, number: 5, noKey: { ver: '2' }, keyObject: { id: {} }, keyNoText: { id: Object.create(null) }, dup: neu('a1') }
        for (let name of _.keys(rows)) {
            let env = getEnv(`idRow-${name}`)
            putCurrent(env)
            let snapBefore = snap(env.fdDwCurrent)
            let r = await run(env, { funDownload: async() => [neu('a1'), rows[name], neu('CON')] })
            assert.strict.deepEqual([r.calls, r.resEnd.msgCancel, r.snapCur], [[], 'error at proc-compare', snapBefore], name)
        }
    })

    //以下為未給funGetCurrent時之預設讀取(sgud/rule R-DW-08): 讀取fdDwCurrent第1層之<主鍵值>.json(逐檔判定見unit-readDataItems)

    //warnRead, 有num個無效數據檔時之warn紀錄
    let warnRead = (num) => {
        return { event: 'read-data-from-current', num, msg: 'some data files in fdDwCurrent are not valid, their items are treated as missing' }
    }

    //warnsRead, 取出讀取前次數據之warn紀錄
    let warnsRead = (ms) => {
        return _.filter(ms, (v) => v.event === 'read-data-from-current')
    }

    it('未給funGetCurrent時, 以fdDwCurrent之數據檔為前次數據: 新增、無差異、變更、失敗重試、刪除各輪皆正確, 不發讀取之warn', async function() {
        let env = getEnv('defaultRounds')
        let rounds = [
            { opt: { download: [old('a1'), old('a2')] }, calls: ['add:a1', 'add:a2'], cur: [old('a1'), old('a2')] },
            { opt: { download: [old('a1'), old('a2')] }, calls: [], cur: [old('a1'), old('a2')] },
            { opt: { download: [neu('a1'), old('a2'), neu(5)], failModify: ['a1'] }, calls: ['add:5', 'modify:a1'], cur: [old('a1'), old('a2'), neu(5)] },
            { opt: { download: [neu('a1'), neu(5)] }, calls: ['remove:a2', 'modify:a1'], cur: [neu('a1'), neu(5)] },
            { opt: { download: [neu('a1'), neu(5)] }, calls: [], cur: [neu('a1'), neu(5)] },
        ]
        for (let [k, c] of rounds.entries()) {
            let r = await run(env, { funGetCurrent: null, ...c.opt })
            assert.strict.deepEqual([r.calls, r.snapCur, warnsRead(r.msChange)], [c.calls, toFiles(c.cur), []], `round ${k}`)
        }
    })

    it('未給funGetCurrent而fdDwCurrent有無效之數據檔時, 視為沒有該項而以新增處理, change事件(含第1輪)與srLog.warn各收到1筆; 全部成功之輪清除, 有失敗項之輪保留', async function() {
        let env = getEnv('defaultInvalid')
        let itemsOld = [old('s1'), old('m1')]
        putCurrent(env, itemsOld)
        fs.writeFileSync(`${env.fdDwCurrent}/broken.json`, '{"id":"bro', 'utf8')
        fs.writeFileSync(`${env.fdDwCurrent}/other.json`, JSON.stringify(old('x')), 'utf8')
        fs.writeFileSync(`${env.fdDwCurrent}/left.tmp`, 'tmp', 'utf8')
        fs.mkdirSync(`${env.fdDwCurrent}/sub`)
        let others = _.omit(snap(env.fdDwCurrent), ['s1.json', 'm1.json'])
        let download = [old('s1'), neu('m1'), neu('broken')]

        let r1 = await run(env, { funGetCurrent: null, download, failModify: ['m1'], failAdd: ['broken'] })
        assert.strict.deepEqual(r1.calls, ['add:broken', 'modify:m1'])
        assert.strict.deepEqual([warnsRead(r1.msWarn), warnsRead(r1.msChange)], [[warnRead(2)], [{ type: 'warn', ...warnRead(2) }]])
        assert.strict.deepEqual(r1.snapCur, { ...toFiles(itemsOld), ...others })
        //warn位於取得前次數據之階段內
        let evs = _.map(_.filter(r1.msChange, (v) => v.event === 'proc-callfun-getCurrent' || v.event === 'read-data-from-current'), (v) => `${v.type}:${v.msg}`)
        assert.strict.deepEqual(evs, ['info:start...', `warn:${warnRead(2).msg}`, 'info:done'])

        let r2 = await run(env, { funGetCurrent: null, download })
        assert.strict.deepEqual([r2.calls, warnsRead(r2.msWarn)], [['add:broken', 'modify:m1'], [warnRead(2)]])
        assert.strict.deepEqual([r2.snapCur, fs.existsSync(`${env.fdDwCurrent}/sub`)], [{ ...toFiles(download), 's1.json': txtSame }, false])

        let r3 = await run(env, { funGetCurrent: null, download })
        assert.strict.deepEqual([r3.calls, warnsRead(r3.msChange)], [[], []])

        //只有1個無效之數據檔時亦發出
        fs.writeFileSync(`${env.fdDwCurrent}/broken.json`, '', 'utf8')
        let r4 = await run(env, { funGetCurrent: null, download })
        assert.strict.deepEqual([r4.calls, warnsRead(r4.msWarn), r4.snapCur], [['add:broken'], [warnRead(1)], r2.snapCur])
    })

    it('未給funGetCurrent而讀取前次數據失敗(占用、無法列舉、第1層有連結)時, 本輪取消而不當成沒有前次數據, 訊息固定, 有系統錯誤碼者帶code', async function() {
        let cases = [
            { name: 'read', fun: 'readFileSync', code: 'EBUSY', msg: 'failed to read fdDwCurrent' },
            { name: 'list', fun: 'readdirSync', code: 'EACCES', msg: 'failed to list fdDwCurrent' },
            { name: 'link', fun: null, msg: 'invalid fdDwCurrent: must not contain a symbolic link or junction' },
        ]
        for (let c of cases) {
            let env = getEnv(`defaultFail-${c.name}`)
            putCurrent(env)
            let snapBefore = snap(env.fdDwCurrent)
            let fp = c.name === 'read' ? `${env.fdDwCurrent}/m1.json` : env.fdDwCurrent
            let link = `${env.fdDwCurrent}/linked`
            if (c.name === 'link') {
                fs.mkdirSync(`${env.fd}/real`)
                fs.symlinkSync(path.resolve(`${env.fd}/real`), link, 'junction')
            }
            let ori = c.fun ? fs[c.fun] : null
            let hit = 0
            let r = null
            try {
                //只於取得前次數據之階段遭拒
                r = await run(env, {
                    funGetCurrent: null,
                    hookEv: (ev) => {
                        ev.on('change', (v) => {
                            if (ori && v.event === 'proc-callfun-getCurrent') {
                                let deny = (...args) => {
                                    if (_.isString(args[0]) && path.resolve(args[0]) === path.resolve(fp)) {
                                        hit++
                                        throw Object.assign(new Error(`${c.code}: mock ${args[0]}`), { code: c.code })
                                    }
                                    return ori.apply(fs, args)
                                }
                                fs[c.fun] = v.msg === 'start...' ? deny : ori
                            }
                            if (v.event === 'end' && fs.existsSync(link)) {
                                fs.unlinkSync(link) //只移除連結本身, 供其後列出資料夾內容
                            }
                        })
                    },
                })
            }
            finally {
                if (ori) {
                    fs[c.fun] = ori
                }
                if (fs.existsSync(link)) {
                    fs.unlinkSync(link)
                }
            }
            assert.ok(!ori || hit > 0, `${c.name}: 替身須實際被呼叫`)
            assert.strict.deepEqual([r.calls, r.resEnd.msgCancel], [[], 'error at proc-callfun-getCurrent'], c.name)
            let es = _.filter(r.msError, (v) => v.event === 'proc-callfun-getCurrent')
            assert.strict.deepEqual(es, [{ event: 'proc-callfun-getCurrent', ...(c.code ? { code: c.code } : {}), msg: c.msg }], c.name)
            assert.strict.deepEqual(snap(env.fdDwCurrent), snapBefore, c.name)
        }
    })

    it('Windows上冒號之主鍵值不操作他檔之資料流: 不搬入、不刪除, 本輪不因此報錯', async function() {
        if (process.platform !== 'win32') {
            this.skip()
        }
        let env = getEnv('colonStream')
        putCurrent(env, [old('s1')])
        fs.writeFileSync(`${env.fdDwCurrent}/s1.json:x.json`, 'stream-x', 'utf8') //s1.json之資料流x.json, 其<主鍵值>為「s1.json:x」
        let download = [old('s1'), neu('a1'), neu('ab:c'), neu('aFail')]
        let funDownload = async() => {
            w.fsCleanFolder(env.fdDwAttime)
            _.each([old('s1'), neu('a1'), neu('ab:c')], (v) => {
                writeItem(env.fdDwAttime, v) //「ab:c.json」寫成檔案ab之資料流
            })
            return _.cloneDeep(download)
        }
        let funGetCurrent = async() => {
            return [old('s1'), old('s1.json:x')]
        }
        let r = await run(env, { funDownload, funGetCurrent, failAdd: ['aFail'] })
        assert.strict.equal(fs.readFileSync(`${env.fdDwCurrent}/s1.json:x.json`, 'utf8'), 'stream-x')
        assert.strict.deepEqual(r.snapCur, toFiles([old('s1'), neu('a1')]))
        assert.strict.deepEqual(r.resEnd.success, { add: ['a1'], modify: [], remove: ['s1.json:x'] })
        assert.strict.deepEqual(idsFailed(r), ['ab:c', 'aFail'])
        assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [1])
        assert.strict.deepEqual(beforeEndErrors(r.msChange), [])
        assert.strict.equal(r.argsBeforeEnd.length, 1)
    })

    it('fdDwCurrent給磁碟機代號時, 於呼叫當下定案為該磁碟機之工作目錄, 逐項搬移於該處進行, 不碰磁碟根', async function() {
        if (process.platform !== 'win32') {
            this.skip() //磁碟機代號僅Windows之路徑語意
        }
        let drive = path.parse(process.cwd()).root.slice(0, 2)
        assert.ok(path.resolve(drive) !== path.resolve(`${drive}/`), '工作目錄不得為磁碟根')
        //磁碟機代號即該磁碟機之工作目錄, 其餘資料夾不得位於其內(R-OPT-02), 故各資料夾用絕對路徑, 本案期間改以另一子資料夾為工作目錄
        let env = _.mapValues(getEnv('driveOnly'), (v) => path.resolve(v))
        let cwdOri = process.cwd()
        let fdCwd = `${env.fd}/cwd`
        w.fsCreateFolder(fdCwd)
        let idAdd = 'zzTestDriveRootAdd'
        let idRem = 'zzTestDriveRootRemove'
        let reRoot = /^[A-Za-z]:[\\/]zzTestDriveRoot/
        let items = [neu(idAdd), neu('aFail')]
        let funDownload = async() => {
            writeItem(env.fdDwAttime, neu(idAdd))
            return _.cloneDeep(items)
        }
        let funGetCurrent = async() => {
            return [old(idRem)]
        }
        let msChange = []
        let argsBeforeEnd = []
        let pm = w.genPm()
        let spy = spyFs({ block: (p) => reRoot.test(p) }) //萬一以磁碟根路徑操作, 一律拋錯而不執行
        try {
            process.chdir(fdCwd)
            let ev = await WDwdataBuilder({
                fdTagRemove: env.fdTagRemove,
                fdDwAttime: env.fdDwAttime,
                fdDwCurrent: drive,
                fdTaskCpActualSrc: env.fdTaskCpActualSrc,
                fdTaskCpSrc: env.fdTaskCpSrc,
                useShowLog: false,
                funDownload,
                funGetCurrent,
                funAdd: async(v) => {
                    if (v.id === 'aFail') {
                        throw new Error('mock fail add')
                    }
                },
                funModify: async() => {},
                funRemove: async() => {},
                funBeforeEnd: async(res) => {
                    argsBeforeEnd.push(_.cloneDeep(res))
                },
            })
            ev.on('change', (msg) => {
                msChange.push(_.cloneDeep(msg))
            })
            ev.on('end', () => {
                pm.resolve()
            })
            await pm
        }
        finally {
            spy.restore()
            process.chdir(cwdOri)
        }
        assert.ok(!_.some(spy.paths, (p) => reRoot.test(p)), 'drive root path accessed')
        assert.strict.deepEqual(_.map(warnsMove(msChange), 'num'), [1]) //前次之idRem無數據檔
        assert.strict.deepEqual(beforeEndErrors(msChange), [])
        assert.strict.equal(argsBeforeEnd.length, 1)
        assert.strict.deepEqual(argsBeforeEnd[0].success, { add: [idAdd], modify: [], remove: [idRem] })
        assert.strict.deepEqual(fs.readdirSync(fdCwd), [`${idAdd}.json`])
    })

    it('Windows上防抖刪除之主鍵值帶禁用字元(不能作待刪標記之檔名)時, 該項不等待而同輪刪除, 列success.remove並發1筆warn, 他項照常', async function() {
        if (process.platform !== 'win32') {
            this.skip() //非Windows可建立該名稱之標記檔
        }
        let env = getEnv('tagInvalid')
        putCurrent(env, [old('r1'), old('s1')])
        let download = [old('s1'), neu('a1')]
        let funGetCurrent = async() => {
            return [old('s1'), old('r1'), old('r?2')]
        }
        let r = await run(env, { download, funGetCurrent, timeToleranceRemove: 60000 })
        assert.strict.equal(r.resEnd.msgCancel, '')
        assert.strict.deepEqual(r.resEnd.failed, [])
        assert.strict.deepEqual(r.resEnd.success, { add: ['a1'], modify: [], remove: ['r1', 'r?2'] })
        assert.strict.deepEqual(r.calls, ['remove:r1', 'remove:r?2', 'add:a1'])
        assert.strict.deepEqual(_.filter(r.msWarn, (v) => v.event === 'proc-remove-callfun-remove'), [
            { event: 'proc-remove-callfun-remove', id: 'r?2', msg: 'key value can not be used as a tag file name, removed without waiting' },
        ])
        assert.strict.deepEqual(r.snapCur, { ...toFiles([neu('a1')]), 's1.json': txtSame }) //全部成功, 完全同步
        assert.strict.deepEqual(fs.readdirSync(env.fdTagRemove).length, 1) //只有r1之待刪標記
        assert.strict.equal(r.argsBeforeEnd.length, 1)
    })

    //beforeEndErrors, 取出結束前階段之error事件
    let beforeEndErrors = (ms) => {
        return _.filter(ms, (v) => {
            return v.type === 'error' && v.event === 'proc-callfun-beforeEnd'
        })
    }

    it('逐項搬移之複製失敗時, 其餘成功項照常搬移, 錯誤記錄於結束前階段且不呼叫funBeforeEnd', async function() {
        let env = getEnv('copyErr')
        putCurrent(env)
        let r = await run(env, {
            failModify: ['m2'],
            hook: {
                add: async(v) => {
                    if (v.id === 'a1') {
                        fs.mkdirSync(`${env.fdDwCurrent}/a1.json`) //使a1之複製目標成為資料夾
                    }
                },
            },
        })
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a2'), neu('m1'), old('m2'), old('s1')]))
        assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), 'msg'), ['failed to copy data file to fdDwCurrent'])
        assert.strict.deepEqual(_.map(_.filter(r.msError, { event: 'proc-callfun-beforeEnd' }), 'msg'), ['failed to copy data file to fdDwCurrent'])
        assert.strict.deepEqual(r.argsBeforeEnd, [])
    })

    it('逐項搬移之刪除失敗時, 其餘成功項照常搬移, 錯誤記錄於結束前階段', async function() {
        let env = getEnv('unlinkErr')
        putCurrent(env)
        let unlinkOri = fs.unlinkSync
        fs.unlinkSync = (fp, ...args) => {
            if (_.endsWith(String(fp).replaceAll('\\', '/'), 'unlinkErr/dwCurrent/r1.json')) {
                throw Object.assign(new Error('mock unlink'), { code: 'EPERM' })
            }
            return unlinkOri(fp, ...args)
        }
        let r = null
        try {
            r = await run(env, { failModify: ['m2'] })
        }
        finally {
            fs.unlinkSync = unlinkOri
        }
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), neu('m1'), old('m2'), old('r1'), old('s1')]))
        assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), 'msg'), ['failed to delete data file from fdDwCurrent'])
        assert.strict.deepEqual(r.argsBeforeEnd, [])
    })

    it('逐項搬移之刪除與複製皆失敗時, 只拋第1個(刪除)錯誤, 訊息固定且帶系統錯誤碼', async function() {
        let env = getEnv('bothErr')
        putCurrent(env)
        let unlinkOri = fs.unlinkSync
        fs.unlinkSync = (fp, ...args) => {
            if (_.endsWith(String(fp).replaceAll('\\', '/'), 'bothErr/dwCurrent/r1.json')) {
                throw Object.assign(new Error('mock unlink'), { code: 'EPERM' })
            }
            return unlinkOri(fp, ...args)
        }
        let logs = []
        let logOri = console.log
        console.log = (...args) => {
            logs.push(util.format(...args))
        }
        let r = null
        try {
            r = await run(env, {
                useShowLog: true,
                failModify: ['m2'],
                hook: {
                    add: async(v) => {
                        if (v.id === 'a1') {
                            fs.mkdirSync(`${env.fdDwCurrent}/a1.json`) //使a1之複製目標成為資料夾
                        }
                    },
                },
            })
        }
        finally {
            console.log = logOri
            fs.unlinkSync = unlinkOri
        }
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a2'), neu('m1'), old('m2'), old('r1'), old('s1')]))
        assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), 'msg'), ['failed to delete data file from fdDwCurrent'])
        let txt = _.filter(logs, (s) => s.includes('failed to delete data file from fdDwCurrent'))
        assert.strict.equal(txt.length, 1)
        assert.ok(txt[0].includes(`code: 'EPERM'`), 'error code not kept')
        assert.strict.deepEqual(r.argsBeforeEnd, [])
    })

    //以下為逐項搬移之就位方式(sgud/rule R-DW-02): 先寫暫存檔再改名, 複製失敗之項維持前次內容; 目標為連結者不經連結寫入

    //withHalfCopy, 執行fun期間, 複製至fdDwCurrent內m1之數據檔(或其暫存檔)者只寫入前半即拋ENOSPC; 回傳fun之結果與發生次數
    let withHalfCopy = async(env, fun) => {
        let copyOri = fs.copyFileSync
        let num = 0
        let pre = path.resolve(env.fdDwCurrent, 'm1.json')
        fs.copyFileSync = (fpSrc, fpTar, ...args) => {
            if (path.resolve(String(fpTar)).startsWith(pre)) {
                num++
                fs.writeFileSync(fpTar, '{"id":"m1","v', 'utf8')
                throw Object.assign(new Error('mock copy'), { code: 'ENOSPC' })
            }
            return copyOri(fpSrc, fpTar, ...args)
        }
        try {
            return { r: await fun(), num }
        }
        finally {
            fs.copyFileSync = copyOri
        }
    }

    _.each([['一般檔案', false], ['他檔之硬連結', true]], ([name, isHard]) => {
        it(`逐項搬移之複製寫到一半失敗而目標為${name}時, 該項維持前次內容且不留暫存檔, 其餘成功項照常搬移, 下一輪補做`, async function() {
            let env = getEnv(`halfCopy_${isHard}`)
            putCurrent(env)
            let fpOther = `${env.fd}/other.txt`
            if (isHard) {
                fs.linkSync(`${env.fdDwCurrent}/m1.json`, fpOther)
            }
            let { r, num } = await withHalfCopy(env, () => run(env, { failModify: ['m2'] }))
            assert.strict.equal(num, 1)
            assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), old('m1'), old('m2'), old('s1')]))
            assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), (v) => [v.msg, v.code]), [['failed to copy data file to fdDwCurrent', 'ENOSPC']])
            assert.strict.deepEqual(r.argsBeforeEnd, [])

            //下一輪仍有失敗項而走逐項搬移: 複製得成者補做, 其他硬連結之內容不變
            r = await run(env, { failModify: ['m2'] })
            assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), neu('m1'), old('m2'), old('s1')]))
            if (isHard) {
                assert.strict.deepEqual(fs.readFileSync(fpOther, 'utf8'), JSON.stringify(old('m1')))
            }
        })
    })

    it('逐項搬移之目標回報為連結(注入)時, 不經連結寫入而屬複製失敗, 其餘成功項照常搬移', async function() {
        let env = getEnv('linkMock')
        putCurrent(env)
        let fpLink = path.resolve(env.fdDwCurrent, 'm1.json')
        let lstatOri = fs.lstatSync
        fs.lstatSync = (...args) => {
            let s = lstatOri(...args)
            if (s && path.resolve(String(args[0])) === fpLink) {
                s.isSymbolicLink = () => true
                s.isFile = () => false
            }
            return s
        }
        let r = null
        try {
            r = await run(env, { failModify: ['m2'] })
        }
        finally {
            fs.lstatSync = lstatOri
        }
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), old('m1'), old('m2'), old('s1')]))
        assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), (v) => [v.msg, v.code]), [['failed to copy data file to fdDwCurrent', 'EINVAL']])
        assert.strict.deepEqual(r.argsBeforeEnd, [])
    })

    it('逐項搬移之目標為檔案連結(限可建立檔案連結之環境)時, 不改寫其指向之檔案, 連結保留, 其餘成功項照常搬移', async function() {
        let env = getEnv('linkReal')
        putCurrent(env)

        //a1(新增項)與m1(變更項)之目標皆為指向資料夾外檔案之連結
        let outs = { a1: `${env.fd}/outsideA1.txt`, m1: `${env.fd}/outsideM1.txt` }
        fs.rmSync(`${env.fdDwCurrent}/m1.json`)
        try {
            _.each(outs, (fpOut, id) => {
                fs.writeFileSync(fpOut, `outside-${id}`, 'utf8')
                fs.symlinkSync(path.resolve(fpOut), `${env.fdDwCurrent}/${id}.json`, 'file')
            })
        }
        catch (err) {
            this.skip() //Windows未具建立連結之權限者, 由上一案(注入)涵蓋
        }

        let r = await run(env, { failModify: ['m2'], funGetCurrent: async() => _.cloneDeep(itemsCur) })
        _.each(outs, (fpOut, id) => {
            assert.strict.deepEqual(fs.readFileSync(fpOut, 'utf8'), `outside-${id}`)
            assert.ok(fs.lstatSync(`${env.fdDwCurrent}/${id}.json`).isSymbolicLink())
        })
        assert.strict.deepEqual(r.snapCur, { ...toFiles([neu('a2'), old('m2'), old('s1')]), 'a1.json': 'outside-a1', 'm1.json': 'outside-m1' })
        assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), 'msg'), ['failed to copy data file to fdDwCurrent'])
        assert.strict.deepEqual(r.argsBeforeEnd, [])
    })

    it('逐項搬移之檔名達單一名稱上限(255字元)時照常搬入', async function() {
        let env = getEnv('nameMax')
        let id = 'n'.repeat(250)
        let r = await run(env, { download: [neu(id), neu('a2')], failAdd: ['a2'] })
        assert.strict.deepEqual(r.snapCur, toFiles([neu(id)]))
        assert.strict.deepEqual([beforeEndErrors(r.msChange), warnsMove(r.msWarn), r.argsBeforeEnd.length], [[], [], 1])
    })

    //以下為逐項搬移時數據檔之狀態讀不到(sgud/rule R-DW-06): 不得當成找不到數據檔而計入warn, 該項記為失敗, 其餘項照常, 本輪以固定訊息失敗而不呼叫funBeforeEnd, 下一輪補做

    //withStateFail, 執行fun期間, 對檔案fp取狀態(lstatSync)之第1次(always為true者每次)拋出系統錯誤code; 回傳fun之結果與發生次數
    let withStateFail = async(fps, code, fun, always = false) => {
        let lstatOri = fs.lstatSync
        let nums = _.map(fps, () => 0)
        let targets = _.map(fps, (fp) => path.resolve(fp))
        fs.lstatSync = (...args) => {
            let i = targets.indexOf(path.resolve(String(args[0])))
            if (i >= 0) {
                nums[i]++
                if (always || nums[i] === 1) {
                    throw Object.assign(new Error(`${code}: mock, lstat '${args[0]}'`), { code })
                }
            }
            return lstatOri(...args)
        }
        try {
            return { r: await fun(), nums }
        }
        finally {
            fs.lstatSync = lstatOri
        }
    }

    //msgDelete, msgCopy, 刪除項與新增、變更項之固定訊息
    let msgDelete = 'failed to delete data file from fdDwCurrent'
    let msgCopy = 'failed to copy data file to fdDwCurrent'

    //unreads, 各站點: 讀不到之檔, 該輪後fdDwCurrent之內容(其餘項已搬移), 固定訊息
    let unreads = [
        {
            name: '刪除項(fdDwCurrent)',
            tag: 'unreadRemove',
            fp: (env) => `${env.fdDwCurrent}/r1.json`,
            files: [neu('a1'), neu('a2'), neu('m1'), old('m2'), old('r1'), old('s1')], //r1未刪
            msg: msgDelete,
        },
        {
            name: '變更項(fdDwAttime)',
            tag: 'unreadModify',
            fp: (env) => `${env.fdDwAttime}/m1.json`,
            files: [neu('a1'), neu('a2'), old('m1'), old('m2'), old('s1')], //m1維持前次內容
            msg: msgCopy,
        },
        {
            name: '新增項(fdDwAttime)',
            tag: 'unreadAdd',
            fp: (env) => `${env.fdDwAttime}/a1.json`,
            files: [neu('a2'), neu('m1'), old('m2'), old('s1')], //a1未進入
            msg: msgCopy,
        },
    ]
    _.each(unreads, (c) => {
        _.each(['EPERM', 'EBUSY'], (code) => {
            it(`逐項搬移之${c.name}讀不到狀態(${code})時, 不計入找不到數據檔之warn, 該項維持前次, 其餘照常, 以固定訊息失敗; 下一輪補做`, async function() {
                let env = getEnv(`${c.tag}-${code}`)
                putCurrent(env)
                let { r, nums } = await withStateFail([c.fp(env)], code, () => run(env, { failModify: ['m2'] }))
                assert.strict.deepEqual(nums, [1])
                assert.strict.deepEqual(r.snapCur, toFiles(c.files))
                assert.strict.deepEqual(warnsMove(r.msWarn), [])
                assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), (v) => [v.msg, v.code]), [[c.msg, code]])
                assert.strict.deepEqual(_.map(_.filter(r.msError, { event: 'proc-callfun-beforeEnd' }), 'msg'), [c.msg])
                assert.strict.deepEqual(r.argsBeforeEnd, [])

                //下一輪仍有失敗項而走逐項搬移: 讀得到者補做
                r = await run(env, { failModify: ['m2'] })
                assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), neu('m1'), old('m2'), old('s1')]))
                assert.strict.deepEqual([beforeEndErrors(r.msChange), warnsMove(r.msWarn), r.argsBeforeEnd.length], [[], [], 1])
            })
        })
    })

    it('逐項搬移時同輪有找不到數據檔與讀不到狀態者, 前者計入warn之num, 後者以第1個(刪除)錯誤失敗', async function() {
        let env = getEnv('unreadMix')
        putCurrent(env)
        let funDownload = async() => {
            w.fsCleanFolder(env.fdDwAttime)
            _.each([neu('a1'), neu('m1'), neu('m2')], (v) => {
                writeItem(env.fdDwAttime, v) //a2不寫數據檔
            })
            fs.writeFileSync(`${env.fdDwAttime}/s1.json`, txtSame, 'utf8')
            return _.cloneDeep(itemsDw)
        }
        let { r } = await withStateFail([`${env.fdDwCurrent}/r1.json`, `${env.fdDwAttime}/a1.json`], 'EPERM', () => run(env, { funDownload, failModify: ['m2'] }), true)
        assert.strict.deepEqual(r.snapCur, toFiles([neu('m1'), old('m2'), old('r1'), old('s1')]))
        assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [1])
        assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), 'msg'), [msgDelete])
        assert.strict.deepEqual(r.resEnd.success, { add: ['a1', 'a2'], modify: ['m1'], remove: ['r1', 'r2'] })
    })

    it('對照: 數據檔不存在(ENOENT、ENOTDIR)或為資料夾者, 照舊計入找不到數據檔之warn, 不視為失敗', async function() {
        for (let code of ['ENOENT', 'ENOTDIR']) {
            let env = getEnv(`unreadNone-${code}`)
            putCurrent(env)
            let { r, nums } = await withStateFail([`${env.fdDwCurrent}/r1.json`, `${env.fdDwAttime}/a1.json`], code, () => run(env, { failModify: ['m2'] }))
            assert.strict.deepEqual(nums, [1, 1])
            assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [2])
            assert.strict.deepEqual([beforeEndErrors(r.msChange), r.argsBeforeEnd.length], [[], 1])
        }
        let env = getEnv('unreadFolder')
        putCurrent(env)
        let r = await run(env, {
            failModify: ['m2'],
            hook: {
                add: async(v) => {
                    if (v.id === 'a1') {
                        fs.unlinkSync(`${env.fdDwAttime}/a1.json`)
                        fs.mkdirSync(`${env.fdDwAttime}/a1.json`)
                    }
                },
            },
        })
        assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [1])
        assert.strict.deepEqual([beforeEndErrors(r.msChange), r.argsBeforeEnd.length], [[], 1])
    })

    //withNameLimit, 執行fun期間, 模擬單一名稱上限為255位元組之檔案系統(Linux與macOS): 逾限之路徑一律拋出ENAMETOOLONG; 回傳fun之結果與發生次數
    let withNameLimit = async(fun) => {
        let oris = {}
        let num = 0
        _.each(['lstatSync', 'statSync', 'openSync', 'readFileSync', 'writeFileSync', 'copyFileSync', 'renameSync', 'unlinkSync', 'rmSync'], (name) => {
            let ori = fs[name]
            oris[name] = ori
            fs[name] = (...args) => {
                let fps = _.includes(['copyFileSync', 'renameSync'], name) ? args.slice(0, 2) : args.slice(0, 1)
                if (_.some(fps, (v) => _.isString(v) && Buffer.byteLength(path.basename(v)) > 255)) {
                    num++
                    throw Object.assign(new Error(`ENAMETOOLONG: mock, ${name}`), { code: 'ENAMETOOLONG' })
                }
                return ori.apply(fs, args)
            }
        })
        try {
            return { r: await fun(), num }
        }
        finally {
            Object.assign(fs, oris)
        }
    }

    //longs, 名稱過長之主鍵: 真檔案系統(33000字元, 逾Windows完整路徑上限32767字元與其他平台之名稱上限; <主鍵值>.json逾255字元, 新增項不處理而列failed), 與模擬名稱上限(90個中文字為270位元組, 而字元數未逾255, 故新增項照常處理)
    let longs = [
        {
            name: '真檔案系統, 路徑逾上限, 新增項列failed',
            tag: 'longReal',
            idAdd: 'L'.repeat(33000),
            idRemove: 'R'.repeat(33000),
            isAdded: false,
            wrap: async(fun) => ({ r: await fun(), num: null }),
        },
        {
            name: '模擬單一名稱上限255位元組',
            tag: 'long255',
            idAdd: '長'.repeat(90),
            idRemove: '刪'.repeat(90),
            isAdded: true,
            wrap: withNameLimit,
        },
    ]
    _.each(longs, (c) => {
        it(`逐項搬移時主鍵過長(${c.name})者, 已處理者計入找不到數據檔之warn而不視為搬移失敗, funBeforeEnd每輪照常被呼叫, 其餘項照常搬移`, async function() {
            let env = getEnv(c.tag)
            putCurrent(env)

            //前提: 該路徑之狀態為名稱過長而讀不到; 過長之主鍵值不輸出於訊息
            let code = ''
            await c.wrap(async() => {
                try {
                    fs.lstatSync(`${env.fdDwAttime}/${c.idAdd}.json`)
                }
                catch (err) {
                    code = err.code
                }
            })
            assert.strict.equal(code, 'ENAMETOOLONG')

            //新增項與刪除項各有一過長之主鍵, 皆無數據檔; m2失敗而走逐項搬移
            let funDownload = async() => {
                w.fsCleanFolder(env.fdDwAttime)
                _.each(itemsDw, (v) => {
                    writeItem(env.fdDwAttime, v)
                })
                return [..._.cloneDeep(itemsDw), neu(c.idAdd)]
            }
            let funGetCurrent = async() => [...readItems(env.fdDwCurrent), old(c.idRemove)]
            for (let i of [1, 2]) {
                let { r, num } = await c.wrap(() => run(env, { funDownload, funGetCurrent, failModify: ['m2'] }))
                assert.ok(num === null || num > 0, `round ${i}: the limit is not reached`)
                assert.ok(_.includes(r.resEnd.success.remove, c.idRemove), `round ${i}: the removed key is processed`)
                assert.strict.equal(_.includes(r.resEnd.success.add, c.idAdd), c.isAdded, `round ${i}: the added key`)
                assert.strict.equal(_.includes(idsFailed(r), c.idAdd), !c.isAdded, `round ${i}: the added key`)
                assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('a2'), neu('m1'), old('m2'), old('s1')]))
                assert.strict.deepEqual(_.map(warnsMove(r.msWarn), 'num'), [c.isAdded ? 2 : 1])
                assert.strict.deepEqual(_.map(beforeEndErrors(r.msChange), 'msg'), [])
                assert.strict.equal(r.argsBeforeEnd.length, 1)
            }
        })
    })

    //verWsemi, 已安裝之wsemi版本; 1.9.128起fsSyncFolder於目標資料夾之狀態讀不到時改為失敗, 較舊版本視為目標不存在而整份複製, 不刪已移除項之檔且不報錯
    let verWsemi = createRequire(import.meta.url)('wsemi/package.json').version
    let cmpVer = w.strCompareForVersion(verWsemi, '1.9.128')
    let isSyncStrict = cmpVer !== null && cmpVer >= 0
    _.each([['一次', false], ['每次', true]], ([nameTimes, always]) => {
        it(`全部成功之輪而fdDwCurrent之狀態${nameTimes}讀不到時, 記錄於結束前階段且不呼叫funBeforeEnd, fdDwCurrent不變, 下一輪補做(限wsemi 1.9.128起: 較舊版本之fsSyncFolder不報錯而留下已移除項之檔, 故略過)`, async function() {
            if (!isSyncStrict) {
                this.skip()
            }
            for (let code of ['EPERM', 'EBUSY']) {
                let env = getEnv(`syncUnread-${always ? 'all' : 'once'}-${code}`)
                putCurrent(env)
                let snapBefore = snap(env.fdDwCurrent)

                //自結束前階段開始起, 令fdDwCurrent本身之取狀態失敗
                let lstatOri = fs.lstatSync
                let fdTar = path.resolve(env.fdDwCurrent)
                let armed = false
                let num = 0
                fs.lstatSync = (...args) => {
                    if (armed && path.resolve(String(args[0])) === fdTar) {
                        num++
                        if (always || num === 1) {
                            throw Object.assign(new Error(`${code}: mock, lstat`), { code })
                        }
                    }
                    return lstatOri(...args)
                }
                let r = null
                try {
                    r = await run(env, {
                        hookEv: (ev) => {
                            ev.on('change', (msg) => {
                                if (msg.event === 'proc-callfun-beforeEnd' && msg.msg === 'start...') {
                                    armed = true
                                }
                            })
                        },
                    })
                }
                finally {
                    fs.lstatSync = lstatOri
                }
                assert.ok(num > 0, 'the injection is not reached')
                assert.strict.equal(beforeEndErrors(r.msChange).length, 1, code)
                assert.strict.deepEqual(r.argsBeforeEnd, [], code)
                assert.strict.deepEqual(r.snapCur, snapBefore, code)

                //下一輪讀得到者補做
                r = await run(env)
                assert.strict.deepEqual(r.snapCur, { ...toFiles(itemsDw), 's1.json': txtSame }, code)
                assert.strict.deepEqual([beforeEndErrors(r.msChange), r.argsBeforeEnd.length], [[], 1], code)
            }
        })
    })

    it('全部成功而完全同步失敗時, 錯誤記錄於結束前階段且不呼叫funBeforeEnd', async function() {
        let env = getEnv('syncErr')
        putCurrent(env)
        let createWriteStreamOri = fs.createWriteStream
        let num = 0
        fs.createWriteStream = (fp, ...args) => {
            //a1.json本身或其同層之暫存檔(fsSyncFolder先寫暫存檔再就位)
            if (String(fp).replaceAll('\\', '/').includes('syncErr/dwCurrent/a1.json')) {
                num++
                throw Object.assign(new Error('mock createWriteStream'), { code: 'EPERM' })
            }
            return createWriteStreamOri(fp, ...args)
        }
        let r = null
        try {
            r = await run(env)
        }
        finally {
            fs.createWriteStream = createWriteStreamOri
        }
        assert.ok(num > 0, 'the injection is not reached')
        assert.strict.equal(beforeEndErrors(r.msChange).length, 1)
        assert.strict.deepEqual(r.argsBeforeEnd, [])
    })

    //以下為本庫自己呼叫使用端紀錄函數與change監聽函數之處(搬移之warn), 錯誤皆隔離, 不成為未處理之rejection, 本輪照常完成(sgud/rule R-DW-04)

    //msgSecret, secrets, 拋出之錯誤訊息與其中之憑證, console輸出與紀錄皆不得出現憑證
    let msgSecret = 'mock failed mongodb://user:p4ssw0rd@host/db token=abc123secret'
    let secrets = ['p4ssw0rd', 'abc123secret']

    //warnMove, a2缺數據檔之輪所發出之搬移warn紀錄
    let warnMove = { event: 'move-data-to-current', num: 1, msg: 'data files of some processed items not found, not moved' }

    //assertNoSecret, 輸出內容不含憑證
    let assertNoSecret = (v) => {
        let txt = util.inspect(v, { depth: 8, breakLength: Infinity, maxStringLength: Infinity })
        _.each(secrets, (s) => {
            assert.ok(!txt.includes(s), `output contains credential ${s}`)
        })
    }

    //watchUnhandled, 執行fn期間改由本函數記錄行程之unhandledRejection(暫時移除mocha之處理器)
    let watchUnhandled = async(fn) => {
        let listenersOri = process.listeners('unhandledRejection')
        let reasons = []
        process.removeAllListeners('unhandledRejection')
        process.on('unhandledRejection', (reason) => {
            reasons.push(reason)
        })
        try {
            let r = await fn()
            //unhandledRejection於微任務清空後判定, 故讓出一個macrotask再取結果
            await new Promise((resolve) => {
                setImmediate(resolve)
            })
            return { r, reasons }
        }
        finally {
            process.removeAllListeners('unhandledRejection')
            _.each(listenersOri, (f) => {
                process.on('unhandledRejection', f)
            })
        }
    }

    //captureConsole, 執行fn期間攔截console.log, funThrow回傳true之輸出另拋錯
    let captureConsole = async(fn, funThrow = () => false) => {
        let consoleLogOri = console.log
        let lines = []
        console.log = (...args) => {
            lines.push(args)
            if (funThrow(args)) {
                throw new Error('mock console.log')
            }
        }
        try {
            let r = await fn()
            return { r, lines }
        }
        finally {
            console.log = consoleLogOri
        }
    }

    //runWarn, 執行一輪a2缺數據檔且m2失敗之偵測(觸發搬移之warn), 另回傳console輸出與unhandledRejection
    let runWarn = async(tag, opt = {}, funThrow) => {
        let env = getEnv(tag)
        putCurrent(env)
        let funDownload = async() => {
            writeDw(env, [neu('a1'), neu('m1'), neu('m2'), old('s1')]) //a2未寫檔
            return _.cloneDeep(itemsDw)
        }
        let u = await watchUnhandled(() => {
            return captureConsole(() => {
                return run(env, { funDownload, failModify: ['m2'], useShowLog: true, ...opt })
            }, funThrow)
        })
        return { ...u.r.r, lines: u.r.lines, reasons: u.reasons }
    }

    //assertRoundDone, 本輪照常完成: 無unhandledRejection, funBeforeEnd收到本輪結果且fdDwCurrent已依成功項更新
    let assertRoundDone = (r) => {
        assert.strict.deepEqual(r.reasons, [])
        assert.strict.equal(r.argsBeforeEnd.length, 1)
        assert.strict.deepEqual(r.resEnd.success, { add: ['a1', 'a2'], modify: ['m1'], remove: ['r1', 'r2'] })
        assert.strict.deepEqual(r.resEnd.msgCancel, '')
        assert.strict.deepEqual(r.snapCur, toFiles([neu('a1'), neu('m1'), old('m2'), old('s1')]))
    }

    //linesOf, 取出第1引數為txt之console輸出
    let linesOf = (r, txt) => {
        return _.filter(r.lines, (v) => {
            return v[0] === txt
        })
    }

    //linesFailed, 取出第1引數以failed結尾之console輸出(本庫與排程器之失效提示)
    let linesFailed = (r) => {
        return _.filter(r.lines, (v) => {
            return _.endsWith(v[0], ' failed')
        })
    }

    it('unhandledRejection偵測器之正例: 未接之reject會被記錄', async function() {
        let u = await watchUnhandled(async() => {
            Promise.reject(new Error('positive control'))
        })
        assert.strict.deepEqual(_.map(u.reasons, 'message'), ['positive control'])
    })

    //kindsFail, 紀錄函數失效之各種形式
    let kindsFail = {
        '同步拋錯': () => {
            throw new Error(msgSecret)
        },
        '回傳被reject之Promise': () => {
            return Promise.reject(new Error(msgSecret))
        },
        '回傳被reject之thenable物件': () => {
            return {
                then: (resolve, reject) => {
                    reject(new Error(msgSecret))
                },
            }
        },
        '回傳被reject之thenable函數': () => {
            let f = () => {}
            f.then = (resolve, reject) => {
                reject(new Error(msgSecret))
            }
            return f
        },
    }

    //genSrLogWarnFail, 僅於搬移之warn紀錄依funFail失效之srLog, msMove記錄搬移之warn紀錄
    let genSrLogWarnFail = (funFail, msMove = []) => {
        return {
            warn: (o) => {
                if (o.event === 'move-data-to-current') {
                    msMove.push({ ...o })
                    return funFail()
                }
            },
        }
    }

    _.each(_.keys(kindsFail), (name, k) => {
        _.each([true, false], (useShowLog) => {
            it(`搬移之srLog.warn${name}(useShowLog=${useShowLog})時, 無unhandledRejection且本輪照常完成, console僅輸出固定訊息`, async function() {
                let msMove = []
                let srLog = genSrLogWarnFail(kindsFail[name], msMove)
                let r = await runWarn(`warnFail${k}_${useShowLog}`, { srLog, useShowLog })
                assertRoundDone(r)
                assert.strict.deepEqual(msMove, [warnMove])
                assert.strict.deepEqual(linesFailed(r), useShowLog ? [['srLog.warn failed']] : [])
                assertNoSecret(r.lines)
            })
        })
    })

    _.each(['同步拋錯', '回傳被reject之Promise'], (name, k) => {
        it(`搬移之srLog.warn${name}且console輸出固定訊息亦拋錯時, 無unhandledRejection且本輪照常完成`, async function() {
            let srLog = genSrLogWarnFail(kindsFail[name])
            let r = await runWarn(`warnConsole${k}`, { srLog }, (args) => {
                return args[0] === 'srLog.warn failed'
            })
            assertRoundDone(r)
            assert.strict.deepEqual(linesFailed(r), [['srLog.warn failed']])
        })
    })

    it('紀錄函數為類別實例之方法且回傳非thenable物件時, 以該實例呼叫, 不輸出失效訊息', async function() {
        class Logger {
            constructor() {
                this.ms = []
            }

            warn(o) {
                this.ms.push({ ...o })
                return this
            }
        }
        let logger = new Logger()
        let r = await runWarn('warnClass', { srLog: logger })
        assertRoundDone(r)
        assert.strict.deepEqual(_.filter(logger.ms, { event: 'move-data-to-current' }), [warnMove])
        assert.strict.deepEqual(linesFailed(r), [])
    })

    it('srLog之各函數於每筆紀錄只取一次並以取得者呼叫, 建構時不預先取用: 取用器與建構後換上之函數皆照常', async function() {

        //srLog, 各函數由取用器提供, 取用時計次, 並驗呼叫時之this
        let reads = { info: 0, warn: 0, error: 0 }
        let got = { info: 0, warn: 0, error: 0 }
        let srLog = {}
        _.each(_.keys(reads), (level) => {
            Object.defineProperty(srLog, level, {
                enumerable: true,
                get: () => {
                    reads[level]++
                    return function(o) {
                        assert.ok(this === srLog, 'this須為srLog')
                        got[level]++
                    }
                },
            })
        })
        let r = await runWarn('srLogGetter', { srLog })
        assertRoundDone(r)
        assert.ok(got.info > 0 && got.warn > 0 && got.error > 0, JSON.stringify(got))
        assert.strict.deepEqual(reads, got)
        assert.strict.deepEqual(linesFailed(r), [])

        //late, 建構後才換上之紀錄函數, 其後之紀錄交給它
        let late = []
        let srLate = { info: () => {} }
        r = await runWarn('srLogLate', {
            srLog: srLate,
            funAfterStart: () => {
                srLate.info = (o) => {
                    late.push(o.event)
                }
            },
        })
        assertRoundDone(r)
        assert.ok(late.includes('proc-callfun-download'), late.join())
    })

    _.each([{ name: '僅提供info', srLog: { info: () => {} } }, { name: '為null', srLog: null }], (c, k) => {
        it(`srLog${c.name}時, 不呼叫warn亦不輸出失效訊息`, async function() {
            let r = await runWarn(`warnNone${k}`, { srLog: c.srLog })
            assertRoundDone(r)
            assert.strict.deepEqual(linesFailed(r), [])
        })
    })

    //errListener, 監聽函數拋出之錯誤
    let errListener = new Error(msgSecret)

    //throwOnMove, change監聽函數僅於搬移之warn事件拋出errListener
    let throwOnMove = (ev) => {
        ev.on('change', (msg) => {
            if (msg.event === 'move-data-to-current') {
                throw errListener
            }
        })
    }

    //genSrLogRec, 記錄warn與error紀錄之srLog
    let genSrLogRec = () => {
        let msWarn = []
        let msError = []
        let srLog = {
            warn: (o) => {
                msWarn.push({ ...o })
            },
            error: (o) => {
                msError.push({ ...o })
            },
        }
        return { srLog, msWarn, msError }
    }

    //recListener, 取出監聽函數錯誤之紀錄
    let recListener = (ms) => {
        return _.filter(ms, { event: 'listener-error' })
    }

    //recListenerOf, 監聽函數name之錯誤紀錄, 訊息已遮憑證
    let recListenerOf = (name, msg = msgSecret) => {
        return { event: 'listener-error', name, msg: w.maskDiagText(msg) }
    }

    _.each([true, false], (useShowLog) => {
        it(`change監聽函數於搬移之warn事件拋錯(無error監聽, useShowLog=${useShowLog})時, 仍呼叫srLog.warn並以srLog.error紀錄(遮憑證), 本輪照常完成`, async function() {
            let { srLog, msWarn, msError } = genSrLogRec()
            let r = await runWarn(`listener_${useShowLog}`, { srLog, useShowLog, hookEv: throwOnMove })
            assertRoundDone(r)
            assert.strict.deepEqual(warnsMove(msWarn), [warnMove])
            assert.strict.deepEqual(recListener(msError), [recListenerOf('change')])
            let ls = linesOf(r, 'change listener failed')
            assert.strict.deepEqual(_.map(ls, (v) => {
                return v[1].message
            }), useShowLog ? [w.maskDiagText(msgSecret)] : [])
            assert.strict.deepEqual(linesFailed(r), ls)
            assertNoSecret(r.lines)
            assertNoSecret(msError)
        })
    })

    it('change監聽函數拋錯且console輸出該提示亦拋錯時, 仍以srLog.error紀錄, 本輪照常完成', async function() {
        let { srLog, msWarn, msError } = genSrLogRec()
        let r = await runWarn('listenerConsole', { srLog, hookEv: throwOnMove }, (args) => {
            return args[0] === 'change listener failed'
        })
        assertRoundDone(r)
        assert.strict.deepEqual(warnsMove(msWarn), [warnMove])
        assert.strict.deepEqual(recListener(msError), [recListenerOf('change')])
    })

    it('change監聽函數拋錯且srLog.error回傳被reject之Promise時, 無unhandledRejection, 本輪照常完成', async function() {
        let srLog = {
            error: (o) => {
                return o.event === 'listener-error' ? Promise.reject(new Error(msgSecret)) : undefined
            },
        }
        let r = await runWarn('listenerRejectLog', { srLog, hookEv: throwOnMove })
        assertRoundDone(r)
        assert.strict.deepEqual(_.map(linesFailed(r), 0), ['change listener failed', 'srLog.error failed'])
        assertNoSecret(r.lines)
    })

    it('change監聽函數拋錯而srLog未提供error時, 只輸出console提示, 本輪照常完成', async function() {
        let msWarn = []
        let srLog = {
            warn: (o) => {
                msWarn.push({ ...o })
            },
        }
        let r = await runWarn('listenerNoError', { srLog, hookEv: throwOnMove })
        assertRoundDone(r)
        assert.strict.deepEqual(warnsMove(msWarn), [warnMove])
        assert.strict.deepEqual(_.map(linesFailed(r), 0), ['change listener failed'])
    })

    it('change監聽函數拋錯而有error監聽函數時, 原錯誤交error監聽函數而不另紀錄, 仍呼叫srLog.warn', async function() {
        let { srLog, msWarn, msError } = genSrLogRec()
        let msEvError = []
        let r = await runWarn('listenerEvError', {
            srLog,
            hookEv: (ev) => {
                ev.on('error', (msg) => {
                    msEvError.push(msg)
                })
                throwOnMove(ev)
            },
        })
        assertRoundDone(r)
        assert.strict.deepEqual(warnsMove(msWarn), [warnMove])
        assert.strict.equal(msEvError.length, 1)
        assert.strict.equal(msEvError[0].fun, 'listener')
        assert.strict.equal(msEvError[0].name, 'change')
        assert.ok(msEvError[0].msg === errListener, 'error listener does not receive the thrown value')
        assert.strict.deepEqual(msEvError[0].args, [{ type: 'warn', ...warnMove }])
        assert.strict.deepEqual(recListener(msError), [])
        assert.strict.deepEqual(linesFailed(r), [])
    })

    it('change監聽函數與error監聽函數皆拋錯時, 兩錯誤皆紀錄(遮憑證), 本輪照常完成', async function() {
        let { srLog, msWarn, msError } = genSrLogRec()
        let r = await runWarn('listenerBoth', {
            srLog,
            hookEv: (ev) => {
                ev.on('error', () => {
                    throw new Error('error listener failed too, password=abc123secret')
                })
                throwOnMove(ev)
            },
        })
        assertRoundDone(r)
        assert.strict.deepEqual(warnsMove(msWarn), [warnMove])
        assert.strict.deepEqual(recListener(msError), [
            recListenerOf('change'),
            recListenerOf('error', 'error listener failed too, password=abc123secret'),
        ])
        assert.strict.deepEqual(_.map(linesFailed(r), 0), ['change listener failed', 'error listener failed'])
        assertNoSecret(r.lines)
        assertNoSecret(msError)
    })

    //onMove, change監聽函數僅於搬移之warn事件呼叫fun並回傳其回傳值
    let onMove = (ev, fun) => {
        ev.on('change', (msg) => {
            return msg.event === 'move-data-to-current' ? fun() : undefined
        })
    }

    //genErrCode, 帶代碼code之錯誤
    let genErrCode = (code) => Object.assign(new Error('mock listener'), { code })

    //監聽函數之錯誤紀錄: 原錯誤有字串代碼者另帶code(遮憑證), 其餘不帶; 同步拋錯與async監聽函數之reject相同(README Breaking changes)
    _.each([
        { name: '字串代碼', code: 'ENOSPC', exp: { code: 'ENOSPC' } },
        { name: '含憑證之字串代碼', code: 'token=abc123secret', exp: { code: 'token=***' } },
        { name: '數字代碼', code: 28, exp: {} },
        { name: '空字串代碼', code: '', exp: {} },
    ], (c, k) => {
        _.each([['同步拋錯', () => {
            throw genErrCode(c.code)
        }], ['之Promise被reject', async() => {
            throw genErrCode(c.code)
        }]], ([way, fun], j) => {
            it(`change監聽函數於搬移之warn事件${way}且錯誤帶${c.name}時, srLog.error之紀錄${_.isEmpty(c.exp) ? '不帶' : '帶'}code, 無unhandledRejection, 本輪照常完成`, async function() {
                let { srLog, msWarn, msError } = genSrLogRec()
                let r = await runWarn(`listenerCode_${k}_${j}`, {
                    srLog,
                    hookEv: (ev) => {
                        onMove(ev, fun)
                    },
                })
                assertRoundDone(r)
                assert.strict.deepEqual(warnsMove(msWarn), [warnMove])
                assert.strict.deepEqual(recListener(msError), [{ ...recListenerOf('change', 'mock listener'), ...c.exp }])
                assert.strict.deepEqual(_.map(linesFailed(r), 0), ['change listener failed'])
                assertNoSecret(msError)
            })
        })
    })

    //監聽函數之錯誤紀錄: 原錯誤之httpStatus為整數者與code並列帶出, 其餘不帶亦不轉型
    _.each([
        { name: '整數與字串代碼', err: { code: 'EHTTP', httpStatus: 503 }, exp: { code: 'EHTTP', httpStatus: 503 } },
        { name: '整數0而無代碼', err: { httpStatus: 0 }, exp: { httpStatus: 0 } },
        { name: '數字字串', err: { httpStatus: '503' }, exp: {} },
        { name: '小數', err: { httpStatus: 503.5 }, exp: {} },
        { name: 'null', err: { httpStatus: null }, exp: {} },
    ], (c, k) => {
        it(`change監聽函數拋錯且錯誤之httpStatus為${c.name}時, srLog.error之紀錄${_.has(c.exp, 'httpStatus') ? '帶' : '不帶'}httpStatus`, async function() {
            let { srLog, msError } = genSrLogRec()
            let r = await runWarn(`listenerHttp_${k}`, {
                srLog,
                hookEv: (ev) => {
                    onMove(ev, () => {
                        throw Object.assign(new Error('mock listener'), c.err)
                    })
                },
            })
            assertRoundDone(r)
            assert.strict.deepEqual(recListener(msError), [{ ...recListenerOf('change', 'mock listener'), ...c.exp }])
        })
    })

    it('async監聽函數被reject而有error監聽函數時, 原錯誤交error監聽函數而不另紀錄; error監聽函數亦被reject時兩錯誤皆紀錄且各帶其code', async function() {
        let err = genErrCode('ENOSPC')
        let msEvError = []
        let logs = genSrLogRec()
        let r = await runWarn('listenerAsyncEvError', {
            srLog: logs.srLog,
            hookEv: (ev) => {
                ev.on('error', (msg) => {
                    msEvError.push(msg)
                })
                onMove(ev, () => Promise.reject(err))
            },
        })
        assertRoundDone(r)
        assert.strict.deepEqual(_.map(msEvError, (v) => [v.fun, v.name, v.msg === err]), [['listener', 'change', true]])
        assert.strict.deepEqual([recListener(logs.msError), linesFailed(r)], [[], []])

        logs = genSrLogRec()
        r = await runWarn('listenerAsyncBoth', {
            srLog: logs.srLog,
            hookEv: (ev) => {
                ev.on('error', () => Promise.reject(genErrCode('EIO')))
                onMove(ev, () => Promise.reject(err))
            },
        })
        assertRoundDone(r)
        assert.strict.deepEqual(_.sortBy(recListener(logs.msError), 'name'), [
            { ...recListenerOf('change', 'mock listener'), code: 'ENOSPC' },
            { ...recListenerOf('error', 'mock listener'), code: 'EIO' },
        ])
    })

    it('end事件之async監聽函數被reject時, 以srLog.error紀錄而無unhandledRejection', async function() {
        let { srLog, msError } = genSrLogRec()
        let r = await runWarn('listenerAsyncEnd', {
            srLog,
            hookEv: (ev) => {
                ev.on('end', () => Promise.reject(genErrCode('ENOSPC')))
            },
        })
        assertRoundDone(r)
        assert.strict.deepEqual(recListener(msError), [{ ...recListenerOf('end', 'mock listener'), code: 'ENOSPC' }])
    })

    //排程器各階段之紀錄亦經本庫轉交使用端之srLog: 失效時同樣隔離, 每筆各輸出一次固定訊息
    _.each(_.keys(kindsFail), (name, k) => {
        it(`srLog.info與srLog.error${name}時, 各筆紀錄皆交到且無unhandledRejection, console僅輸出固定訊息, 本輪照常完成`, async function() {
            let got = { info: [], error: [] }
            let r = await runWarn(`logStageFail_${k}`, {
                srLog: {
                    info: (o) => {
                        got.info.push(_.omit(o, ['type']))
                        return kindsFail[name]()
                    },
                    error: (o) => {
                        got.error.push(_.omit(o, ['type']))
                        return kindsFail[name]()
                    },
                },
            })
            assertRoundDone(r)
            let msOf = (type) => _.map(_.filter(r.msChange, { type }), (v) => _.omit(v, ['type']))
            assert.ok(got.info.length > 0 && got.error.length === 1)
            assert.strict.deepEqual(got, { info: msOf('info'), error: msOf('error') })
            assert.strict.deepEqual([linesOf(r, 'srLog.info failed').length, linesOf(r, 'srLog.error failed').length], [got.info.length, 1])
            assertNoSecret(r.lines)
        })
    })

    //跨套件規格(診斷輸出與遮罩)D5: wsemi共用語料之wire案經本庫監聽函數錯誤之紀錄呼叫點, 以語料之verify判定
    //  本庫未宣告任何秘密, 取只依憑證樣式與憑證鍵名之案T07、K09; 本路徑輸出遮罩後之拷貝, 不取要求原物件輸出之案
    _.each(['T07', 'K09'], (id) => {
        it(`共用語料${id}經監聽函數錯誤之紀錄: console輸出符合語料期望, srLog.error之msg不含憑證`, async function() {
            let c = _.find(corpus.cases, { id })
            assert.ok(c && c.wire, 'corpus wire case must exist')
            let ctx = corpus.mkCtx({ util: true })
            let value = c.make(ctx)
            let { srLog, msError } = genSrLogRec()
            let r = await runWarn(`corpus_${id}`, {
                srLog,
                hookEv: (ev) => {
                    ev.on('change', (msg) => {
                        if (msg.event === 'move-data-to-current') {
                            throw value
                        }
                    })
                },
            })
            assertRoundDone(r)
            let ls = linesOf(r, 'change listener failed')
            assert.strict.equal(ls.length, 1)
            assert.strict.equal(corpus.verify(c, ls[0][1], ctx), null)
            let es = recListener(msError)
            assert.strict.equal(es.length, 1)
            if (id === 'T07') {
                assert.strict.equal(corpus.verify(c, es[0].msg, ctx), null)
            }
            assert.ok(_.every(ctx.extra, (s) => {
                return !es[0].msg.includes(s)
            }), 'msg must not carry unregistered credential values')
        })
    })

    //funsThrow, 使用端階段函數失效之形式, 其錯誤交排程器處理
    let funsThrow = {
        '同步拋錯': () => {
            throw new Error('mock stage')
        },
        '回傳被reject之Promise': () => {
            return Promise.reject(new Error('mock stage'))
        },
    }
    _.each([{ opt: 'funAfterStart', event: 'proc-callfun-afterStart' }, { opt: 'funBeforeEnd', event: 'proc-callfun-beforeEnd' }], (c, k) => {
        _.each(_.keys(funsThrow), (name, j) => {
            it(`${c.opt}${name}時, 由排程器紀錄該階段之error事件, 無unhandledRejection`, async function() {
                let env = getEnv(`stage${k}_${j}`)
                putCurrent(env)
                let u = await watchUnhandled(() => {
                    return run(env, { [c.opt]: funsThrow[name] })
                })
                assert.strict.deepEqual(u.reasons, [])
                assert.strict.deepEqual(_.map(u.r.msError, 'event'), [c.event])
            })
        })
    })

})
