import fs from 'fs'
import path from 'path'
import _ from 'lodash-es'
import w from 'wsemi'
import assert from 'assert/strict'
import chkFolderLink from '../src/chkFolderLink.mjs'


//連結檢查所看之項目(sgud/rule R-OPT-03): 為所給路徑所指之項目本身, 結尾之分隔字元與'.'段不使判定跟進連結
describe('paths', function() {

    let fdRoot = path.resolve('./test/_tmp/paths')

    after(function() {
        w.fsDeleteFolder(fdRoot)
    })

    describe('chkFolderLink', function() {

        //real(資料夾), file(檔案), link(指向real)
        let fd = path.join(fdRoot, 'link')
        let link = path.join(fd, 'link')

        before(function() {
            fs.mkdirSync(path.join(fd, 'real', 'sub'), { recursive: true })
            fs.writeFileSync(path.join(fd, 'file'), 'x', 'utf8')
            fs.symlinkSync(path.join(fd, 'real'), link, 'junction')
        })

        after(function() {
            fs.unlinkSync(link)
        })

        _.each(['', '/', '///', '/.', '/./', '/.//.'], (tail) => {
            it(`連結本身(結尾為「${tail}」)拋固定訊息, 訊息以所給鍵名稱之`, function() {
                assert.throws(() => chkFolderLink(`${link}${tail}`, 'fdX'), (err) => {
                    assert.deepEqual([err.message, err.code], ['invalid fdX: must not be a symbolic link or junction', undefined])
                    return true
                })
            })
        })

        it('取狀態之函數遇結尾帶分隔字元者即跟進連結(Windows以外之系統行為, 以替身造之), 連結本身仍拋固定訊息', function() {
            let lstatSync = fs.lstatSync
            fs.lstatSync = (p, ...args) => {
                return /[\\/]\.?$/.test(p) ? fs.statSync(p, ...args) : lstatSync(p, ...args)
            }
            try {
                _.each(['', '/', '///', '/.', '/./'], (tail) => {
                    assert.throws(() => chkFolderLink(`${link}${tail}`, 'fdX'), { message: 'invalid fdX: must not be a symbolic link or junction' })
                })
            }
            finally {
                fs.lstatSync = lstatSync
            }
        })

        _.each([
            ['資料夾', () => path.join(fd, 'real')],
            ['資料夾加分隔字元', () => `${path.join(fd, 'real')}/`],
            ['上層為連結之資料夾', () => path.join(link, 'sub')],
            ['上層為連結而不存在者', () => path.join(link, 'none')],
            ['不存在者', () => path.join(fd, 'none', 'x')],
            ['檔案(由其後之建立資料夾回報)', () => path.join(fd, 'file')],
        ], ([name, gen]) => {
            it(`${name}不拋錯`, function() {
                chkFolderLink(gen(), 'fdX')
            })
        })

    })

})
