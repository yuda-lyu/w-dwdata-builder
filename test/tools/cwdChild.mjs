//cwdChild, 於甲夾呼叫後立即切換工作目錄到乙夾, 待該輪結束後於stdout印出{ result, calls, errors }之JSON
//供unit-cwd以子行程執行: 工作目錄為整個行程共用, 不於測試行程內切換
//用法: node cwdChild.mjs <甲夾> <乙夾> <opt之JSON> <funAdd須失敗之主鍵值, 可不給>
import fs from 'fs'
import path from 'path'
import WDwdataBuilder from '../../src/WDwdataBuilder.mjs'


let [, , fdA, fdB, optJson, idFail] = process.argv

//items, 本輪下載: same內容未變, mod變更, neu新增; 前次之old不在其內而為刪除
let items = [{ id: 'same', v: 1 }, { id: 'mod', v: 2 }, { id: 'neu', v: 1 }]

let calls = []
let errors = []
let rec = (mode) => async (v) => {
    calls.push(`${mode} ${v.id}`)
    if (v.id === idFail) {
        throw new Error('mock fail')
    }
}

process.chdir(fdA)
let pm = WDwdataBuilder({
    ...JSON.parse(optJson),
    useShowLog: false,
    funDownload: async () => {
        let fd = path.join(fdA, '_dwAttime') //使用端以絕對路徑寫入, 使本案只驗套件自己之路徑
        for (let item of items) {
            fs.writeFileSync(path.join(fd, `${item.id}.json`), JSON.stringify(item), 'utf8')
        }
        return items
    },
    funAdd: rec('add'),
    funModify: rec('modify'),
    funRemove: rec('remove'),
})
process.chdir(fdB) //呼叫後立即切換, 先於套件之任何等待

let ev = await pm
ev.on('error', (msg) => {
    errors.push(msg)
})
let result = await new Promise((resolve) => {
    ev.on('end', resolve)
})
console.log(JSON.stringify({ result, calls, errors }))
