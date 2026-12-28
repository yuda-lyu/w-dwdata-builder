# w-dwdata-builder
A builder for download data.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-builder.svg?style=flat)](https://npmjs.org/package/w-dwdata-builder) 
[![license](https://img.shields.io/npm/l/w-dwdata-builder.svg?style=flat)](https://npmjs.org/package/w-dwdata-builder) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-builder.svg)](https://npmjs.org/package/w-dwdata-builder) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-builder.svg)](https://npmjs.org/package/w-dwdata-builder) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-builder.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-builder)

## 定位
比對新舊下載數據並驅動新增、變更與刪除任務之建構器

## 何時用 / 不適用
- 適用:定期抓取清單型數據(下載與讀取前次數據由自給之 `funDownload`、`funGetCurrent` 實作,兩者必給),只對新增、變更與刪除之項呼叫 `funAdd`、`funModify`、`funRemove`
- 適用:某項處理失敗時其餘項照常處理,失敗與未處理之項下輪重試
- 適用:前次數據以檔案保存於 `fdDwCurrent`(各項為 `<主鍵值>.json`),行程重啟後仍可接續比對
- 不適用:要現成之來源下載器,FTP/SFTP 檔案請用 w-dwdata-ftp,臺灣中央氣象署地震資料請用 w-dwdata-tweq、w-dwdata-tweqmp 或 w-dwdata-tweqod
- 不適用:只需比對清單並驅動任務、不需維護 `fdDwCurrent` 數據檔者,請直接用 w-data-scheduler
- 不適用:刪除須延後確認者(`funRemove` 於偵測到缺漏之當輪即呼叫;`timeToleranceRemove` 只延後移除觸發任務紀錄,說明見 w-data-scheduler)
- 不適用:HTTP 請求之重試與節制(本套件不發任何請求),可參考 w-dwdata-source
- 不適用:內建定時器,每次呼叫只執行一輪,週期執行須自行安排

## API 一覽
<!-- wpt:api:start -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WDwdataBuilder | [opt], [opt.keyId], [opt.fdTagRemove], [opt.fdDwAttime], [opt.fdDwCurrent], [opt.fdTaskCpActualSrc], [opt.fdTaskCpSrc], [opt.srLog], [opt.useShowLog], [opt.funDownload], [opt.funGetCurrent], [opt.funAdd], [opt.funModify], [opt.funRemove], [opt.funAfterStart], [opt.funBeforeEnd], [opt.timeToleranceRemove] | 基於檔案之下載數據變更驅動任務建構器 |

<!-- wpt:api:end -->

## Installation

### Using npm(ES6 module):
```alias
npm i w-dwdata-builder
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-dwdata-builder/blob/master/g.mjs)]
```alias
import fs from 'fs'
import _ from 'lodash-es'
import w from 'wsemi'
import WDwdataBuilder from './src/WDwdataBuilder.mjs'

//fdResult, 額外創建供另產結果之用
let fdResult = `./_result`
w.fsCleanFolder(fdResult)

//fdTagRemove
let fdTagRemove = `./_tagRemove`
w.fsCleanFolder(fdTagRemove)

//fdDwAttime
let fdDwAttime = `./_dwAttime`
w.fsCleanFolder(fdDwAttime)

//fdDwCurrent
let fdDwCurrent = `./_dwCurrent`
w.fsCleanFolder(fdDwCurrent)

//fdTaskCpActualSrc
let fdTaskCpActualSrc = `./_taskCpActualSrc`
w.fsCleanFolder(fdTaskCpActualSrc)

//fdTaskCpSrc
let fdTaskCpSrc = `./_taskCpSrc`
w.fsCleanFolder(fdTaskCpSrc)

//funDownload
let funDownload = async() => {

    //fsCleanFolder, 每輪寫入前先清空, 使fdDwAttime只含本輪之項
    w.fsCleanFolder(fdDwAttime)

    //items
    let items = [
        {
            'id': '114115',
            'tag': '2025082116374751115',
            'number': '115',
            'time': '2025-08-21T16:37:47+08:00',
            'timeRec': '2025-08-21 16:37:47',
            'timeTag': '20250821163747',
            'ml': '5.1',
        },
        {
            'id': '114116',
            'tag': '2025082214061554116',
            'number': '116',
            'time': '2025-08-22T14:06:15+08:00',
            'timeRec': '2025-08-22 14:06:15',
            'timeTag': '20250822140615',
            'ml': '5.4',
        },
    ]

    _.each(items, (v) => {

        let fp = `${fdDwAttime}/${v.id}.json`

        fs.writeFileSync(fp, JSON.stringify(v), 'utf8')

    })

    return items
}

//funGetCurrent
let funGetCurrent = async() => {

    //vfps
    let vfps = w.fsTreeFolder(fdDwCurrent, { levelLimit: 1 })
    // console.log('vfps', vfps)

    //items
    let items = []
    _.each(vfps, (v) => {

        //check, 只讀各項之數據檔
        if (v.isFolder || !_.endsWith(v.name, '.json')) {
            return
        }

        let j = fs.readFileSync(v.path, 'utf8')
        let item = JSON.parse(j)

        items.push(item)

    })

    return items
}

//funRemove
let funRemove = async(v) => {

    let fd = `${fdResult}/${v.id}`

    if (w.fsIsFolder(fd)) {
        w.fsDeleteFolder(fd)
    }

}

//funAdd
let funAdd = async(v) => {

    let fd = `${fdResult}/${v.id}`

    if (w.fsIsFolder(fd)) {
        w.fsCleanFolder(fd)
    }

    //do somethings

}

//funModify
let funModify = async(v) => {

    let fd = `${fdResult}/${v.id}`

    if (w.fsIsFolder(fd)) {
        w.fsCleanFolder(fd)
    }

    //do somethings

}

let opt = {
    fdTagRemove,
    fdDwAttime,
    fdDwCurrent,
    fdTaskCpActualSrc,
    fdTaskCpSrc,
    funDownload,
    funGetCurrent,
    funRemove,
    funAdd,
    funModify,
}
let ev = await WDwdataBuilder(opt) //選項或資料夾無效時reject
ev.on('change', (msg) => {
    delete msg.type
    delete msg.timeRunStart
    delete msg.timeRunEnd
    delete msg.timeRunSpent
    console.log('change', msg)
})
// change { event: 'start', msg: 'running...' }
// change { event: 'proc-callfun-afterStart', msg: 'start...' }
// change { event: 'proc-callfun-afterStart', msg: 'done' }
// change { event: 'proc-callfun-download', msg: 'start...' }
// change { event: 'proc-callfun-download', num: 2, msg: 'done' }
// change { event: 'proc-callfun-getCurrent', msg: 'start...' }
// change { event: 'proc-callfun-getCurrent', num: 0, msg: 'done' }
// change { event: 'proc-compare', msg: 'start...' }
// change {
//   event: 'proc-compare',
//   numRemove: 0,
//   numAdd: 2,
//   numModify: 0,
//   numSame: 0,
//   msg: 'done'
// }
// change { event: 'proc-add-callfun-add', id: '114115', msg: 'start...' }
// change { event: 'proc-add-callfun-add', id: '114115', msg: 'done' }
// change { event: 'proc-add-callfun-add', id: '114116', msg: 'start...' }
// change { event: 'proc-add-callfun-add', id: '114116', msg: 'done' }
// change { event: 'proc-callfun-beforeEnd', msg: 'start...' }
// change { event: 'proc-callfun-beforeEnd', msg: 'done' }
// change { event: 'end', msg: 'done' }
```

## 用法
以固定清單取代下載來源,連跑 2 輪.範例會於目前資料夾建立並清空 `_dwAttime`、`_dwCurrent` 等工作資料夾,請於空資料夾執行:

```alias
import fs from 'fs'
import w from 'wsemi'
import WDwdataBuilder from 'w-dwdata-builder/src/WDwdataBuilder.mjs'

let fdDwAttime = './_dwAttime'
let fdDwCurrent = './_dwCurrent'
w.fsCleanFolder(fdDwAttime)
w.fsCleanFolder(fdDwCurrent)

//source, 下載來源之現況(取代真實之下載)
let source = []

let opt = {
    fdDwAttime,
    fdDwCurrent,
    //funDownload, 各項寫為fdDwAttime/<id>.json並回傳清單
    funDownload: async() => {
        w.fsCleanFolder(fdDwAttime)
        for (let v of source) {
            fs.writeFileSync(`${fdDwAttime}/${v.id}.json`, JSON.stringify(v), 'utf8')
        }
        return source
    },
    //funGetCurrent, 讀回前次處理成功之數據, 只讀各項之數據檔
    funGetCurrent: async() => {
        return w.fsTreeFolder(fdDwCurrent, { levelLimit: 1 })
            .filter((v) => !v.isFolder && v.name.endsWith('.json'))
            .map((v) => JSON.parse(fs.readFileSync(v.path, 'utf8')))
    },
    funAdd: async(v) => console.log('add', v.id),
    funModify: async(v) => console.log('modify', v.id),
    funRemove: async(v) => console.log('remove', v.id),
}

//run, 執行1輪, 由end事件取得本輪結果
let run = async(items) => {
    source = items
    let ev = await WDwdataBuilder(opt)
    return new Promise((resolve) => ev.on('end', resolve))
}

let r1 = await run([{ id: '114115', ml: '5.1' }, { id: '114116', ml: '5.4' }])
// => add 114115
// => add 114116
console.log(JSON.stringify(r1))
// => {"success":{"add":["114115","114116"],"modify":[],"remove":[]},"failed":[],"msgCancel":"","compare":{"numRemove":0,"numAdd":2,"numModify":0,"numSame":0}}

let r2 = await run([{ id: '114116', ml: '5.6' }])
// => remove 114115
// => modify 114116
console.log(JSON.stringify(r2))
// => {"success":{"add":[],"modify":["114116"],"remove":["114115"]},"failed":[],"msgCancel":"","compare":{"numRemove":1,"numAdd":0,"numModify":1,"numSame":0}}
```

## Breaking changes

### Comparison numbers in the round result, and the same id rules on every system
Applies to the release after 1.1.77. It needs `w-data-scheduler` 1.0.108 or later; its [Breaking changes](https://github.com/yuda-lyu/w-data-scheduler#breaking-changes) apply to this package as well.

- **Round result** (the argument of `funBeforeEnd` and of the `end` listeners): it has the additional field `compare`, the numbers found by the comparison, `{ numRemove, numAdd, numModify, numSame }`. It is `null` when the round ended before the comparison was complete.
- **Ids that cannot be a file name** (used when successful items are applied one by one)
    - **Before**: the rules of the running platform were used. On systems other than Windows, ids with `: < > " | ? *` or control characters were applied. Reserved device names of Windows, such as `nul` or `con`, were applied on every system.
    - **After**: the rules of Windows are used on every system, including the reserved device names. Such an item stays in `success`, is not applied, and is counted by the `warn` event `move-data-to-current` (`num`).
- **`funAfterStart` and `funBeforeEnd` that return a thenable** (an object with a `then` function that is not a native promise, such as a query object of a database library)
    - **Before**: the round went on without waiting for it, and an error of it was lost.
    - **After**: it is awaited like a promise. An error cancels the round (`funAfterStart`) or is reported as an `error` event of `proc-callfun-beforeEnd` (`funBeforeEnd`).
- **Migration**: allow the extra `compare` field if you compare whole result objects, and use ids that are valid file names on Windows.

### Data files applied one by one are replaced, not overwritten
Applies to the release after 1.1.76.

- **Copying the data file of an added or changed item**. It concerns rounds in which some items failed or were not processed, where the successful items are applied to `fdDwCurrent` one by one.
    - **Before**: the data file in `fdDwCurrent` was overwritten in place. When the copy failed (for example the disk was full), its previous content was lost or cut off. When a link was at that path, the content was written to the target of the link.
    - **After**: the content is written to a temporary file in `fdDwCurrent` (its name ends with `.tmp`), which is then renamed to `<id>.json`, as in a round where every item succeeds. When the copy fails, the previous content is kept and the temporary file is removed.
    - The copy now fails when a link is at the path of the data file and, on Windows, when another program keeps the data file open (after retries of about 0.3 seconds) or when it is a read-only file that has other hard links. Such an item is reported like any other failed copy: an `error` event of `proc-callfun-beforeEnd` with `failed to copy data file to fdDwCurrent`, and `funBeforeEnd` is not called. The other items are applied.
    - If the process is ended during a copy, the temporary file can stay in `fdDwCurrent` until the next round in which every item succeeds.
- **Removing listeners from the returned object** (for example `ev.removeAllListeners('change')`)
    - **Before**: rounds in which every item succeeded then applied the items one by one, so other files in `fdDwCurrent` were neither updated nor deleted.
    - **After**: `fdDwCurrent` is made an exact copy of `fdDwAttime`, no matter which listeners are present.
- **`listener-error` records** (`srLog.error`) of the `move-data-to-current` event also have `code` when the error of the listener has a string code.
- **Migration**
    - Read only the `.json` files in `funGetCurrent`, as in the examples above.
    - Do not keep files in `fdDwCurrent` open while a round is running, and use ordinary files there instead of links.
    - Allow the extra `code` field if you compare whole `srLog` records.
    - If your code follows an earlier version of the example, also empty `fdDwAttime` at the start of `funDownload`, and do not continue with `ev.on` after catching an error of `WDwdataBuilder`: there is no returned object in that case.

### A file at the path of a working folder has the code `ENOTDIR`
Applies to the release after 1.1.74, with `wsemi` 1.9.128.

- **Folders that cannot be created**: when a file is at the path of `fdDwAttime`, `fdDwCurrent`, `fdTaskCpActualSrc` or `fdTaskCpSrc`, the error `invalid <name>: can not be created or used as a folder` now has the `code` `ENOTDIR`. Before, it had no `code`. The message is unchanged.
- **Folders whose state cannot be read** (for example no permission)
    - `fdTaskCpActualSrc` and `fdTaskCpSrc`: the returned promise is rejected with the message above and the system error code. Before, the round went on as if the folder were missing.
    - `fdDwCurrent`, in a round that processes every item successfully: `fdDwCurrent` stays unchanged, an `error` event of `proc-callfun-beforeEnd` with the system error code is recorded, and `funBeforeEnd` is not called. Before, the data files were copied without deleting those of the removed items, and the round ended normally.
- **Migration**: compare the message or the `code`, not the absence of a `code`.

### A data file whose state cannot be read is reported as a failure
Applies to the release after 1.1.74. It concerns rounds in which some items failed or were not processed, where the successful items are applied to `fdDwCurrent` one by one.

- **Before**: when the system could not tell the state of the data file of an item (for example no permission, or the file is in use), the file was taken as missing. The item was only counted by the `warn` event `move-data-to-current`, and the round ended normally.
- **After**: the item is handled like one whose file cannot be deleted or copied, and it is not counted in `num`. The other items are applied; then an `error` event of `proc-callfun-beforeEnd` is recorded with `failed to delete data file from fdDwCurrent` or `failed to copy data file to fdDwCurrent` (the system error code is in `code`), and `funBeforeEnd` is not called.
    - `fdDwCurrent` keeps the previous content of that item. When `funGetCurrent` reads `fdDwCurrent`, the next round finds the same difference and processes the item again. When the previous data comes from elsewhere, such as your own database, the next round finds no difference for that item, because `funAdd`, `funModify` or `funRemove` has already succeeded; that item in `fdDwCurrent` is then corrected by the next round in which the item changes again and is processed successfully, or by the next round that finds a difference and processes every item successfully, which makes `fdDwCurrent` an exact copy of `fdDwAttime`.
    - A data file that really does not exist is counted by the `warn` event as before. This includes a key that makes the name or the path of its data file longer than the file system allows: such a file can not exist, so it is not taken as a file that can not be read, and `funBeforeEnd` is called.
- **Migration**: nothing to change. Use the `end` event for work that has to run after every round, because `funBeforeEnd` is not called in such a round.

### Rounds are shorter with a delete delay, and overlapping rounds are canceled
Applies to the release after 1.1.73. It needs the release of `w-data-scheduler` after 1.0.104; its [Breaking changes](https://github.com/yuda-lyu/w-data-scheduler#breaking-changes) apply to this package as well.

- **`timeToleranceRemove > 0`**
    - **Before**: every round took about one more second.
    - **After**: the check of expired delete tags runs right after the main stage, so a round ends sooner. If you start the next round when the previous one ends, there are more rounds in the same time.
- **`error` events and `srLog.error` records** also have `code` when the original error has a string code, for example `ENOSPC`.
- **Overlapping rounds**: a round that starts while another round of the same process uses the same `fdTaskCpActualSrc` or `fdTaskCpSrc` is canceled. None of your functions is called, and `msgCancel` is `another round is running with the same task record folders`.
    - **Before**: both rounds ran, and the same item could be processed twice.
    - A function of yours that never finishes keeps its round open, so the later rounds in that process are canceled. Rounds in different processes are not detected.
- **Migration**: allow the extra `code` field if you compare whole event objects, and give your functions their own time limit.

### Invalid options are rejected, and the working folders must not overlap
Applies to the release after 1.1.72.

In each case below the returned promise rejects. When an option or the folder layout is rejected, no folder is created.

- **Invalid option values.** `undefined` and `null` still mean "not given".
    - **Before**: a `keyId` or folder option that was not a non-empty string fell back to its default (a blank string was used as given); a `timeToleranceRemove` that was not a non-negative integer became `0`, which turned the delay off, so data missing from one download was removed at once; `funAfterStart` or `funBeforeEnd` that was not a function was never called.
    - **After**: the message is `invalid opt.<name>: must be …`. `keyId` must be a non-blank string; each folder option a non-blank string without NUL characters; `timeToleranceRemove` a non-negative safe integer or its decimal string (`'1h'`, `-1`, `1.5`, `'0x10'` and `1e21` are rejected); `funAfterStart` and `funBeforeEnd` functions.
    - The messages for the required functions changed from `invalid funDownload` (and so on) to `invalid opt.funDownload: must be a function`.
- **Options are read from a plain object.** `opt` must be a plain object, `undefined` or `null`; arrays, functions and class instances are rejected with `invalid opt: must be a readable object`. Only own properties are read, values inherited through the prototype are ignored.
- **The five working folders** (`fdTagRemove`, `fdDwAttime`, `fdDwCurrent`, `fdTaskCpActualSrc`, `fdTaskCpSrc`) must not be the same or contain one another: `invalid working folders: they must not be the same or contain one another`. This includes the defaults, and `fdTagRemove` even when `timeToleranceRemove` is `0`. The real locations are compared (directory links, 8.3 names and the `\\?\` prefix are resolved, and a folder that does not exist yet is placed under its nearest existing parent), without regard to case on Windows. If the real location of one of them cannot be read (for example a link whose target is missing), the message is `invalid working folders: they must be paths whose real location can be read`.
    - **Before**: delete tags or task states kept inside `fdDwCurrent` were deleted when a fully successful round copied `fdDwAttime` onto it.
- **Folders that cannot be created** (`fdDwAttime`, `fdDwCurrent`, `fdTaskCpActualSrc`, `fdTaskCpSrc`), for example because a file is at that path, are rejected with `invalid <name>: can not be created or used as a folder`; a system error code is on `code`. Folders created before the failing one are kept.
    - **Before**: construction succeeded for `fdDwAttime` and `fdDwCurrent`, and the rounds failed afterwards.
- **Migration**: pass `undefined` or `null` for options you do not set, give the delay in milliseconds, and give the five folders separate paths, none inside another.

### Ids that cannot be a file name are not applied, and `wsemi` 1.9.86
Applies to the release after 1.1.48. It needs `wsemi` 1.9.86 or later.

- **Data file `<id>.json` of an item** (used when successful items are applied one by one): the name is checked with `isFileName` of `wsemi`, with the rules of the running platform (superseded, see above), and the path must be inside the folder.
    - **Before**: only ids that the platform treated as containing a path were left out. On Windows an id with a colon could reach something other than the data file of that item (such as a data stream of another file) and could make the end of the round fail. On other systems an id with a backslash was applied.
    - **After**: ids with `/` or `\` on any system, and on Windows also ids with `: < > " | ? *` or control characters, are not applied. No data file of such an item is read, written or deleted, the other items are applied as usual, the item stays in `success` and is counted by the `warn` event `move-data-to-current` (`num`). A data file whose path would be outside its folder is not applied either, which happens when `fdDwAttime` or `fdDwCurrent` is a bare drive letter such as `D:`.
- **Errors while applying successful items**: the `error` event of `proc-callfun-beforeEnd` (and `srLog.error`) now has the message `failed to delete data file from fdDwCurrent` or `failed to copy data file to fdDwCurrent` instead of a message such as `operation failed (code EPERM)`. The system error code is the `code` property of the error, shown in the console output when `useShowLog` is on.
- **Task state** in `fdTaskCpActualSrc` and `fdTaskCpSrc` (from `wsemi` 1.9.86)
    - **Before**: a task state that could not be read or written was ignored.
    - **After**: if a folder cannot be used (for example a file is at that path, or a folder is at the path of its record file), the round stops at its start with an `error` event of `proc-coreDetect` (superseded: the promise returned by `WDwdataBuilder` is now rejected instead); no function of yours is called, `fdDwCurrent` is not changed, and the `end` result is empty with an empty `msgCancel`. If a record file is damaged (not a JSON object) or cannot be written, each item that needs it is listed in `failed` with `failed to update task state` after your function has run, in every round until the file is fixed.
- **Links** (from `wsemi` 1.9.86)
    - A volume mount point junction that points into a different parent folder is now treated like any other junction: as `fdDwAttime` it makes the copy to `fdDwCurrent` fail, and as `fdDwCurrent` the files of removed items are no longer deleted by that copy.
    - A file in `fdDwCurrent` that has other hard links is replaced instead of overwritten, so the other links keep their content.
- **Migration**: use ids that are valid file names if each item is stored as `<id>.json`; do not parse the previous error messages; delete a damaged task record file (`fpHash.json`); use ordinary folders for the folder options.

### Errors of your logger and listeners no longer stop a round, and credentials are masked
Applies to the release after 1.1.47. It needs `w-data-scheduler` 1.0.79 or later; its [Breaking changes](https://github.com/yuda-lyu/w-data-scheduler#breaking-changes) apply to this package as well (`funDownload` is its `funGetNew`).

- **`srLog` functions** (`info`, `warn`, `error`)
    - **Before**: a rejected promise (for example from an `async` logger) was unhandled, which ends a Node.js process by default. A synchronous throw could fail the stage in progress, for example cancel the round with `error at proc-callfun-download`. For the `warn` record `move-data-to-current` of this package, a synchronous throw was silently ignored and a rejection was unhandled.
    - **After**: both are caught and the round continues. With `useShowLog` a fixed message (`srLog.info failed`, `srLog.warn failed` or `srLog.error failed`, without the original error) is printed. The returned promise is not awaited.
- **Listeners of the returned object** (`change`, `end`)
    - **Before**: a listener that threw synchronously could cancel the stage in progress or end the process. On the `move-data-to-current` event of this package it also prevented the `srLog.warn` call.
    - **After**: the error is caught and the round continues. If you listen to the `error` event of the returned object, it receives `{ fun: 'listener', name, msg, args }` (`msg` is the thrown value, not masked). Otherwise `srLog.error` receives `{ event: 'listener-error', name, msg }`, and with `useShowLog` the console prints `change listener failed` or `end listener failed` with the error.
    - A listener that returns a rejected native promise, such as an `async` listener, is handled in the same way.
- **Credentials** such as URL passwords, `password=...`, `token=...` and `Bearer ...` are replaced by `***` in the `msg` of `error` events and in the console output.
- **Delete tags** (`timeToleranceRemove > 0`): a broken tag file in `fdTagRemove` no longer stops the other pending removals; it is kept and reported as an `error` event. See the `w-data-scheduler` notes for the accepted time format.
- **Folders** (`wsemi` 1.9.85, required by that scheduler version): `fdDwAttime` and `fdDwCurrent` must not be the same folder or contain each other, and `fdDwAttime` must not contain links (symbolic links or junctions). Otherwise, when every item succeeded and `fdDwAttime` is copied to `fdDwCurrent`, an `error` event of `proc-callfun-beforeEnd` is recorded, `fdDwCurrent` is not updated and `funBeforeEnd` is not called.
- **Migration**: do not use a throwing logger or listener to stop a round (throw from `funAfterStart`, `funDownload` or `funGetCurrent` instead), do not rely on credentials appearing in logs, and keep `fdDwAttime` and `fdDwCurrent` as separate folders without links.

### Only successfully processed items go into `fdDwCurrent`
Applies to the release after 1.1.45. It needs `w-data-scheduler` 1.0.77 or later, where one failing item no longer cancels the round.

Before `funBeforeEnd` is called, `fdDwCurrent` is updated from the result of the round.

- **Before**: `fdDwCurrent` was always made an exact copy of `fdDwAttime`, no matter whether items had failed or the round had been canceled. When `funGetCurrent` reads `fdDwCurrent`, a failed item was therefore never retried.
- **After**:
    - The round was canceled (`msgCancel` is not empty: an error of `funAfterStart`, `funDownload`, `funGetCurrent` or of the comparison, `no data`, `no difference`): `fdDwCurrent` is not changed.
    - Every item found by the comparison succeeded: `fdDwCurrent` is made an exact copy of `fdDwAttime` (as before).
    - Some items failed or were not processed: only the successful items are applied. An added or changed item copies `fdDwAttime/<id>.json` to `fdDwCurrent`, a removed item deletes `fdDwCurrent/<id>.json`, and all other files keep their previous content. So a failed addition does not appear, a failed change keeps the old version, a failed removal is not removed, and they are compared and processed again in the next round.
- **New**: `funBeforeEnd` receives the result of the round, and the `end` listeners receive the same content. A failed item is also reported by the `error` event of its stage and by the `warn` event `fail-items-stage-main`.

```alias
{
    success: { add: [], modify: [], remove: [] }, //ids (values of keyId) processed successfully
    failed: [ //failed items
        { id: '114116', mode: 'add', event: 'proc-add-callfun-add', msg: 'funAdd failed' },
    ],
    msgCancel: '', //why no item was processed in this round (e.g. 'no data', 'no difference'), otherwise ''
    compare: { numRemove: 0, numAdd: 1, numModify: 0, numSame: 0 }, //numbers found by the comparison, null when it was not completed (added after 1.1.77)
}
```

- **Migration**:
    - Store the data of each item as its own file `<id>.json` (`<id>` is the value of `keyId`) at the first level of `fdDwAttime`, containing only that item, as in the example above. In a round with failed or unprocessed items, a successful item without such a file (or whose id contains a path separator) is not applied; the `warn` event `move-data-to-current` reports how many (`num`), and the next round compares them again. With other layouts, such as all items in one file, `fdDwCurrent` is only updated in a round where every item succeeded.
    - Empty `fdDwAttime` in `funDownload` before writing, as in the example above; this package does not empty it. A file left from an earlier round is copied to `fdDwCurrent` with the rest after a fully successful round, so an item that is gone is found as removed again in every round, and is not built again when it comes back.
    - `funAdd`, `funModify` and `funRemove` must be safe to call again.
    - Do not expect `fdDwCurrent` to equal `fdDwAttime` after every round, and treat an item as done only when it is in `success`.
    - If a file cannot be copied or deleted while applying the successful items, the other items are still applied, then an `error` event of `proc-callfun-beforeEnd` is recorded and `funBeforeEnd` is not called.

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-builder/global.html).
