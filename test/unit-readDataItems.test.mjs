import fs from 'fs'
import path from 'path'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert/strict'
import readDataItems from '../src/readDataItems.mjs'


//讀取資料夾第1層之數據檔<主鍵值>.json(sgud/rule R-DW-08), 供預設funGetCurrent使用, 亦供深層匯入w-dwdata-builder/src/readDataItems.mjs使用
describe('readDataItems', function() {

    //fdRoot, 各案使用獨立資料夾
    let fdRoot = './test/_tmp/readDataItems'

    after(function() {
        w.fsDeleteFolder(fdRoot)
    })

    //getCase, 建立案例資料夾並寫入各檔{檔名: 文字}
    let getCase = (tag, files = {}) => {
        let fd = `${fdRoot}/${tag}`
        w.fsCleanFolder(fd)
        _.each(files, (s, fn) => {
            fs.writeFileSync(`${fd}/${fn}`, s, 'utf8')
        })
        return fd
    }

    //read, 讀取並把others轉為檔名, 供比對; 另驗others各項為fsTreeFolder之元素格式且全部項目不重複不遺漏
    let read = (fd, keyId = 'id') => {
        let r = readDataItems(fd, 'fdX', keyId)
        assert.deepEqual(_.keys(r).sort(), ['items', 'numInvalid', 'others'])
        let tree = w.fsTreeFolder(fd, { levelLimit: 1 })
        let names = _.map(r.others, 'name')
        assert.deepEqual(r.others, _.filter(tree, (v) => names.includes(v.name)))
        assert.equal(r.items.length + r.others.length, tree.length)
        return { items: r.items, others: names, numInvalid: r.numInvalid }
    }

    let s = (o) => JSON.stringify(o)

    it('只取第1層名稱以.json結尾之一般檔案; 其他檔案與子資料夾列於others而不讀取、不計為無效', function() {
        let fd = getCase('basic', {
            'a1.json': s({ id: 'a1', ver: '1' }),
            '5.json': s({ id: 5, ver: '2' }),
            'left.tmp': '{',
            'meta.txt': 'meta',
            'x.JSON': s({ id: 'x' }),
            'json': '{',
        })
        fs.mkdirSync(`${fd}/sub.json`)
        fs.writeFileSync(`${fd}/sub.json/b1.json`, s({ id: 'b1' }), 'utf8')
        assert.deepEqual(read(fd), {
            items: [{ id: 5, ver: '2' }, { id: 'a1', ver: '1' }],
            others: ['json', 'left.tmp', 'meta.txt', 'sub.json', 'x.JSON'],
            numInvalid: 0,
        })
    })

    it('空資料夾得空清單', function() {
        assert.deepEqual(read(getCase('empty')), { items: [], others: [], numInvalid: 0 })
    })

    it('檔首有標記者照常讀取', function() {
        let fd = getCase('bom', { 'a1.json': `\ufeff${s({ id: 'a1' })}` })
        assert.deepEqual(read(fd), { items: [{ id: 'a1' }], others: [], numInvalid: 0 })
    })

    it('以keyId所指之欄位為主鍵', function() {
        let fd = getCase('keyId', { 't1.json': s({ id: 'x', tag: 't1' }), 'x.json': s({ id: 'x', tag: 't1' }) })
        assert.deepEqual(read(fd, 'tag'), { items: [{ id: 'x', tag: 't1' }], others: ['x.json'], numInvalid: 1 })
        assert.deepEqual(read(fd), { items: [{ id: 'x', tag: 't1' }], others: ['t1.json'], numInvalid: 1 })
    })

    //kpInvalid, 讀得到而內容無效者, 檔名皆為a1.json
    let kpInvalid = {
        '空檔': '',
        '截斷': '{"id":"a',
        '兩個檔首標記': `\ufeff\ufeff${s({ id: 'a1' })}`,
        'null': 'null',
        '陣列': s([{ id: 'a1' }]),
        '字串': s('a1'),
        '沒有主鍵': s({ ver: '1' }),
        '主鍵值為null': s({ id: null }),
        '主鍵值為物件': s({ id: { a: 1 } }),
        '主鍵值為陣列': s({ id: ['a1'] }),
        '主鍵值為布林': s({ id: true }),
        '主鍵值為他項': s({ id: 'a2' }),
        '主鍵值僅大小寫不同': s({ id: 'A1' }),
        '主鍵值多一空白': s({ id: 'a1 ' }),
    }
    _.each(_.keys(kpInvalid), (name, k) => {
        it(`內容無效(${name})者計入numInvalid並列於others, 他項照常`, function() {
            let fd = getCase(`invalid-${k}`, { 'a1.json': kpInvalid[name], 'b1.json': s({ id: 'b1' }) })
            assert.deepEqual(read(fd), { items: [{ id: 'b1' }], others: ['a1.json'], numInvalid: 1 })
        })
    })

    it('主鍵值不轉型: 檔名為true.json、null.json、.json而主鍵值為布林、null、空字串者為無效', function() {
        let fd = getCase('noCast', { 'true.json': s({ id: true }), 'null.json': s({ id: null }), '.json': s({ id: '' }), 'a.json': s({ id: ['a'] }) })
        assert.deepEqual(read(fd), { items: [], others: ['.json', 'a.json', 'null.json', 'true.json'], numInvalid: 4 })
    })

    //errOf, 取得讀取時拋出之錯誤
    let errOf = (fd) => {
        try {
            readDataItems(fd, 'fdX', 'id')
        }
        catch (err) {
            return err
        }
        return null
    }

    //errWith, 對路徑fp呼叫fs[name]時拋code之系統錯誤, 回傳讀取所得之錯誤[訊息, 自有欄位]
    let errWith = (fd, name, fp, code) => {
        let ori = fs[name]
        let hit = 0
        fs[name] = (...args) => {
            if (typeof args[0] === 'string' && path.resolve(args[0]) === path.resolve(fp)) {
                hit++
                throw Object.assign(new Error(`${code}: mock ${fp}`), { code })
            }
            return ori.apply(fs, args)
        }
        let err = null
        try {
            err = errOf(fd)
        }
        finally {
            fs[name] = ori
        }
        assert.ok(hit > 0, '替身須實際被呼叫')
        return [err && err.message, { ...err }]
    }

    it('數據檔讀取失敗或種類無從判定時拋固定訊息, 系統錯誤碼於code, 不得當成沒有該項', function() {
        let fd = getCase('readFail', { 'a1.json': s({ id: 'a1' }), 'left.tmp': '{' })
        assert.deepEqual(errWith(fd, 'readFileSync', `${fd}/a1.json`, 'EBUSY'), ['failed to read fdX', { code: 'EBUSY' }])
        assert.deepEqual(errWith(fd, 'lstatSync', `${fd}/a1.json`, 'EACCES'), ['failed to read fdX', { code: 'EACCES' }])
    })

    it('資料夾無法列舉或不存在時拋固定訊息, 系統錯誤碼於code, 不得當成空資料夾', function() {
        let fd = getCase('listFail', { 'a1.json': s({ id: 'a1' }) })
        assert.deepEqual(errWith(fd, 'readdirSync', fd, 'EACCES'), ['failed to list fdX', { code: 'EACCES' }])
        let err = errOf(`${fdRoot}/none`)
        assert.equal(err && err.message, 'failed to list fdX')
    })

    //links, 第1層之連結: 名稱是否以.json結尾、指向資料夾或已不存在者皆拒絕
    _.each([
        { name: '指向資料夾', fn: 'linked', real: true },
        { name: '指向資料夾而名稱以.json結尾', fn: 'linked.json', real: true },
        { name: '指向已不存在之處', fn: 'dangling', real: false },
    ], (c, k) => {
        it(`第1層有連結(${c.name})時拋固定訊息`, function() {
            let fd = getCase(`link-${k}`, { 'a1.json': s({ id: 'a1' }) })
            let fdReal = `${fdRoot}/link-${k}-real`
            if (c.real) {
                w.fsCleanFolder(fdReal)
            }
            let link = `${fd}/${c.fn}`
            fs.symlinkSync(path.resolve(fdReal), link, 'junction')
            let err = errOf(fd)
            fs.unlinkSync(link)
            assert.deepEqual([err && err.message, { ...err }], ['invalid fdX: must not contain a symbolic link or junction', {}])
        })
    })

    it('第2層以下之連結不查', function() {
        let fd = getCase('linkDeep', { 'a1.json': s({ id: 'a1' }) })
        let fdReal = `${fdRoot}/linkDeep-real`
        w.fsCleanFolder(fdReal)
        fs.mkdirSync(`${fd}/sub`)
        fs.symlinkSync(path.resolve(fdReal), `${fd}/sub/linked`, 'junction')
        let r = read(fd)
        fs.unlinkSync(`${fd}/sub/linked`)
        assert.deepEqual(r, { items: [{ id: 'a1' }], others: ['sub'], numInvalid: 0 })
    })

})
