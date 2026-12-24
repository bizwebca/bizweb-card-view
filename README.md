# BizWeb Card View

A free PCF control that turns any Dataverse view in a model-driven app into a drag and drop card board. Each record is a card and each status reason is a column.

By [BizWeb Design](https://www.bizweb.ca). Developed by Hassan Kazemi.

![BizWeb Card View board](media/board.jpg)

## Features

- Works with any table and view. With no settings, lanes come from the table's status reasons, in the colors set on each choice.
- Drag to change status. Dropping a card in another lane saves the status reason and its matching status. If Dataverse rejects the change, the card goes back and the error is shown.
- Hover to see the record. The hover card lists every column in the view.
- Clickable lookups. Open the related record from the hover card or from the card itself.
- Click to open. One click opens the record in a dialog. Double-click opens the full form.
- Other lane sources. Choice, lookup, Yes/No, and business process flow stage (read-only).
- Card options. Up to five extra lines, an accent color, compact spacing, manual ordering, and light or dark theme.

![Hover card with lookup links](media/hover-card.jpg)

## Install

1. Download `BizWebCardView_managed.zip` from the Releases page of this repository.
2. In [make.powerapps.com](https://make.powerapps.com), go to **Solutions** and select **Import solution**.
3. Open the table, view or subgrid where you want the board, add the **BizWeb Card View** component, and publish.

The view must include the lane column (Status Reason by default). The board shows a warning if it is missing.

## Settings

All settings are optional.

| Setting | Default | What it does |
|---|---|---|
| Swimlane column | `statuscode` | Logical name of the column that creates the lanes |
| Swimlane source type | Status / Status Reason | Choice, Status, Lookup, Business Process Flow stage, or Yes/No |
| Card title column | Primary name | Column used as the card title |
| Card subtitle column | None | Up to five logical names, separated by commas |
| Card accent color column | None | Column that holds a hex color for the card stripe |
| Manual sort column | None | Orders cards in a lane. A decimal column also allows manual ordering by drag and drop |
| Records to load | 100 | Records loaded at once. "Load more" gets the rest |
| Lane colors | Auto | Colors from Dataverse, or neutral grey |
| Density | Comfortable | Comfortable or compact |
| Theme mode | Auto | Auto, light or dark |
| Cards start | Collapsed | Whether the extra lines start expanded |

## Known limits

- Status changes follow the table's own rules. Some tables, such as Case and Opportunity, need a specific closing action and can reject a direct change.
- Lookup lanes show the first 30 records of the related table.
- Model-driven apps only. The board uses table metadata and record dialogs that canvas apps and Power Pages do not provide.

## Build from source

Requires Node.js 22.18 or later and the .NET SDK.

```powershell
npm install
npm test
npm run build
dotnet build solution/CardViewSolution.cdsproj -c Release -p:SolutionPackageType=Both
```

The managed and unmanaged solutions are written to `solution/bin/Release`.

## Credits

BizWeb Card View is based on open source work by [Jeroen Jonckheer](https://github.com/JeroenJonckheer), used under the MIT License. BizWeb Design added the hover card, lookup links, click-to-open dialog, status and status reason updates, multi-line and collapsible cards, and date and text ordering.

Drag and drop uses [dnd kit](https://github.com/clauderic/dnd-kit) by Claudéric Demers (MIT License).

## License

[MIT](LICENSE)
