import _ from 'lodash-es'
import assert from 'assert/strict'
import isIdName from '../src/isIdName.mjs'
import genIsCaseDup from '../src/genIsCaseDup.mjs'


//主鍵值可否作單一檔名與資料夾名, 與清單內僅大小寫不同之判定(sgud/rule R-DW-07), 供深層匯入w-dwdata-builder/src/…使用
describe('idName', function() {

    //withPlatform, 暫時以指定值取代process.platform, 結束後還原
    let withPlatform = (platform, f) => {
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        Object.defineProperty(process, 'platform', { ...desc, value: platform })
        try {
            return f()
        }
        finally {
            Object.defineProperty(process, 'platform', desc)
        }
    }

    //oks, <id>與<id>.json皆可作單一檔名者
    let oks = {
        '一般': 'a1',
        '數字': 123,
        '小數': 1.5,
        '負數': -7,
        '開頭有點': '.x',
        '中間有點': 'x..y',
        '中間有空白': 'a b',
        '開頭有空白': ' a',
        '中文': '中文',
        '符號': 'a(1)\'#%&;=,+@!~^`$[]{}',
        '保留裝置名為其一部分': 'console',
        '250字元': 'L'.repeat(250),
    }

    //bads, 不可者; 前6類之<id>.json本身可作檔名, 只有<id>不可
    let bads = {
        'NaN': Number.NaN,
        '結尾為點': 'a.',
        '結尾為空白': 'a ',
        '一個點': '.',
        '兩個點': '..',
        '空字串': '',
        '斜線': 'a/b',
        '反斜線': 'a\\b',
        '冒號': 'a:b',
        '萬用字元': 'a*b',
        '問號': 'a?b',
        '直線': 'a|b',
        '雙引號': 'a"b',
        '小於': 'a<b',
        '大於': 'a>b',
        '控制字元': 'a\u0001b',
        'NUL字元': 'a\u0000b',
        '保留裝置名': 'CON',
        '保留裝置名帶副檔名': 'nul.txt',
        '保留裝置名帶上標數字': 'COM\u00b9',
        '不成對之代理字元': 'a\ud800',
        '251字元': 'L'.repeat(251),
        '255字元': 'L'.repeat(255),
        '33000字元': 'L'.repeat(33000),
        '未定義': undefined,
        'null': null,
        '物件': { a: 1 },
        '陣列': ['a'],
        '布林': true,
        '函數': () => 'a',
    }

    _.each(['win32', 'linux', 'darwin'], (platform) => {
        it(`isIdName: 平台為${platform}時, 主鍵值與<主鍵值>.json皆可作單一檔名者為true, 其餘為false(各平台結果相同)`, function() {
            _.each(oks, (v, name) => {
                assert.equal(withPlatform(platform, () => isIdName(v)), true, name)
            })
            _.each(bads, (v, name) => {
                assert.equal(withPlatform(platform, () => isIdName(v)), false, name)
            })
        })
    })

    //dupsOf, 依序以同一判定函數判定names各項
    let dupsOf = (names) => {
        let isCaseDup = genIsCaseDup()
        return _.map(names, (v) => isCaseDup(v))
    }

    it('genIsCaseDup: 與較前之另一名稱僅大小寫不同者為true, 完全相同者為false; 被判為true者之後仍以最先出現之寫法為準', function() {
        assert.deepEqual(dupsOf(['Key', 'KEY', 'key', 'Key', 'KEY', 'other', 'Other']), [false, true, true, false, true, false, true])
        assert.deepEqual(dupsOf(['a', 'a', 'b']), [false, false, false])
    })

    it('genIsCaseDup: 各次呼叫所得之判定函數互不影響', function() {
        let f = genIsCaseDup()
        let g = genIsCaseDup()
        assert.deepEqual([f('Key'), g('KEY'), f('KEY'), g('KEY')], [false, false, true, false])
    })

    it('genIsCaseDup: 數字與其文字為同一名稱', function() {
        assert.deepEqual(dupsOf([5, '5', 5]), [false, false, false])
    })

    //逐字元轉小寫: 整串轉小寫時字尾之Σ轉為ς而與σ不同; 會多拒絕某些檔案系統實際分得開之名稱, 不會漏判英文字母
    it('genIsCaseDup: 逐字元轉小寫比對, 不受字在詞中之位置影響; 轉小寫後長度改變之字元不轉', function() {
        assert.deepEqual(dupsOf(['\u0391\u03a3', '\u03b1\u03c3']), [false, true]) //ΑΣ, ασ
        assert.notEqual('\u0391\u03a3'.toLowerCase(), '\u03b1\u03c3'.toLowerCase())
        assert.deepEqual(dupsOf(['\u0391\u03a3', '\u03b1\u03c2']), [false, false]) //ΑΣ, ας
        assert.deepEqual(dupsOf(['\u00df', '\u1e9e']), [false, true]) //ß, ẞ
        assert.deepEqual(dupsOf(['k', '\u212a']), [false, true]) //k, 克耳文符號K
        assert.deepEqual(dupsOf(['i\u0307', '\u0130']), [false, false]) //i加上方點, İ(轉小寫後為2字元)
        assert.deepEqual(dupsOf(['\u{10400}', '\u{10428}']), [false, true]) //輔助平面之大小寫字母
        assert.deepEqual(dupsOf(['ab', 'a', 'A']), [false, false, true])
    })

})
