# Morphin workload demos

Run `pnpm install --frozen-lockfile`, `pnpm build`, and `pnpm demo`. Open the loopback address printed by the server.

The four LiveComponent-style examples use the built Morphin bundle to update server-rendered HTML. The Node demo server supplies deterministic data and stateless responses so the same renderers can provide benchmark fixtures. The frame example uses Hotwire Turbo for navigation and Morphin through Turbo's frame render hook.

| Demo | Try it | Symfony UX reference |
| --- | --- | --- |
| Live catalog | Type `Studio lamp`, change the category, then paginate the results. | [Live Pagination](https://ux.symfony.com/demos/pagination/live-pagination) |
| Dependent fields | Enter a routing note, then choose the Coastal depot. The loading bays change and a gate field appears. | [Dependent Form Fields](https://ux.symfony.com/demos/live-component/dependent-form-fields) |
| Inline editing | Edit the supply list label, submit an empty label, then save a valid one. | [Inline Editing](https://ux.symfony.com/demos/live-component/inline-edit) |
| Invoice lines | Change a quantity, add a line, and remove another line. The total updates with each response. | [Invoice Creator](https://ux.symfony.com/demos/live-component/invoice) |
| Turbo Frames | Type a scratch note, reverse or paginate the 250-row order queue, then refresh the 120-card inventory frame. | [Turbo Frames handbook](https://turbo.hotwired.dev/handbook/frames) |

The demo shows elapsed DOM update time after each response. Use the benchmark runner for comparisons. The scripted fixture wraps each large frame as a complete root so every library gets an equivalent input. The interactive Turbo renderer keeps the frame element and morphs its children.

```sh
pnpm test:demos
pnpm bench --full --case=demo
pnpm bench --matrix --case=catalog/demo --shots=5
```
