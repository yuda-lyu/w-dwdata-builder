# w-dwdata-builder
A builder for download data.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-dwdata-builder.svg?style=flat)](https://npmjs.org/package/w-dwdata-builder) 
[![license](https://img.shields.io/npm/l/w-dwdata-builder.svg?style=flat)](https://npmjs.org/package/w-dwdata-builder) 
[![npm download](https://img.shields.io/npm/dt/w-dwdata-builder.svg)](https://npmjs.org/package/w-dwdata-builder) 
[![npm download](https://img.shields.io/npm/dm/w-dwdata-builder.svg)](https://npmjs.org/package/w-dwdata-builder) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-dwdata-builder.svg)](https://www.jsdelivr.com/package/npm/w-dwdata-builder)

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-dwdata-builder/global.html).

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
let ev = await WDwdataBuilder(opt)
    .catch((err) => {
        console.log(err)
    })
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

## Breaking changes

### Ids that cannot be a file name are not applied, and `wsemi` 1.9.86
Applies to the release after 1.1.48. It needs `wsemi` 1.9.86 or later.

- **Data file `<id>.json` of an item** (used when successful items are applied one by one): the name is checked with `isFileName` of `wsemi`, with the rules of the running platform, and the path must be inside the folder.
    - **Before**: only ids that the platform treated as containing a path were left out. On Windows an id with a colon could reach something other than the data file of that item (such as a data stream of another file) and could make the end of the round fail. On other systems an id with a backslash was applied.
    - **After**: ids with `/` or `\` on any system, and on Windows also ids with `: < > " | ? *` or control characters, are not applied. No data file of such an item is read, written or deleted, the other items are applied as usual, the item stays in `success` and is counted by the `warn` event `move-data-to-current` (`num`). A data file whose path would be outside its folder is not applied either, which happens when `fdDwAttime` or `fdDwCurrent` is a bare drive letter such as `D:`.
- **Errors while applying successful items**: the `error` event of `proc-callfun-beforeEnd` (and `srLog.error`) now has the message `failed to delete data file from fdDwCurrent` or `failed to copy data file to fdDwCurrent` instead of a message such as `operation failed (code EPERM)`. The system error code is the `code` property of the error, shown in the console output when `useShowLog` is on.
- **Task state** in `fdTaskCpActualSrc` and `fdTaskCpSrc` (from `wsemi` 1.9.86)
    - **Before**: a task state that could not be read or written was ignored.
    - **After**: if a folder cannot be used (for example a file is at that path, or a folder is at the path of its record file), the round stops at its start with an `error` event of `proc-coreDetect`; no function of yours is called, `fdDwCurrent` is not changed, and the `end` result is empty with an empty `msgCancel`. If a record file is damaged (not a JSON object) or cannot be written, each item that needs it is listed in `failed` with `failed to update task state` after your function has run, in every round until the file is fixed.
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
    - Rejections of `async` listeners are not caught; handle errors inside your `async` listener.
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
}
```

- **Migration**:
    - Store the data of each item as its own file `<id>.json` (`<id>` is the value of `keyId`) at the first level of `fdDwAttime`, containing only that item, as in the example above. In a round with failed or unprocessed items, a successful item without such a file (or whose id contains a path separator) is not applied; the `warn` event `move-data-to-current` reports how many (`num`), and the next round compares them again. With other layouts, such as all items in one file, `fdDwCurrent` is only updated in a round where every item succeeded.
    - `funAdd`, `funModify` and `funRemove` must be safe to call again.
    - Do not expect `fdDwCurrent` to equal `fdDwAttime` after every round, and treat an item as done only when it is in `success`.
    - If a file cannot be copied or deleted while applying the successful items, the other items are still applied, then an `error` event of `proc-callfun-beforeEnd` is recorded and `funBeforeEnd` is not called.
