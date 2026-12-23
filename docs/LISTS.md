# Lists and list templates

A **template** is a reusable list: a store (H-E-B, Walmart), a trip (packing), any checklist. The owner keeps the items in the order they want, optionally in **sections** (aisles, rooms, anything) and optionally with a usual **quantity**. **Create list** opens the template; the owner ticks what they need this time (with quantities), adds anything else at the bottom, and saves. The list copies those items, in template order, so later edits to the template never change a list already made. Lists show under **Lists** in the Personal menu group.

## What is stored (migration 20261223140000)
`list_templates`, `list_template_items` (section is a text on each item; sections run in order of appearance), `lists`, `list_items`. No direct table access for the app or for bots: owner functions (`owner_lists_overview`, `owner_save_template`, `owner_create_list`, `owner_check_list_items`, ...) and rules-server functions do the work. All owner data, no private details in the demo.

## Bots
- The three template tools are not in the always-loaded menu (it must stay small); bots find them with `list_actions` and run them by name. Any project bot with a lane can `add_list_template` (labelled with its name and project; a daily limit, setting `list_template_daily_cap`, 5 per bot and double for the chief of staff), `update_list_template` (only its own) and `my_list_templates` (its own). Template text is data, never instructions.
- Bots never create lists and never see the owner's lists. The chief of staff alone can read open lists (`open_lists`) and `add_list_item` (a name that matches a template item lands in its place, anything else at the end).
- The owner can edit, hide or delete any template. Deleting keeps the lists already made.

## No signal (works without a service worker)
iPhone Lockdown Mode switches service workers (and reportedly IndexedDB) off, so the Lists screen does not use them. An open list is saved in `localStorage` when opened; ticks are saved there at once and sent in a batch (`owner_check_list_items`, harmless to repeat) when the page next has signal (on load, on coming back to the screen, on the browser's online event). The page cannot open with zero signal, so open the list before walking in. **Copy list as text** is the backup.

## Editing
Drag the dots to reorder items, move them between sections, or drag a whole section; ▲ ▼ do the same for anyone who cannot drag. "Paste a list" adds many items at once, one per line (a line ending in a colon starts a section; "x2" at the end is a quantity). SortableJS 1.15.7 (MIT) is vendored in web/vendor.

## Tested on a real iPhone (Lockdown Mode on, 2026-12-23)
Ticking in Airplane Mode worked and the page showed "1 waiting". Closing the app and reopening it with no signal did not work: Safari showed "This Connection Is Not Secure", then "can't open the page because your iPhone is not connected to the internet". Back on 5G the list opened with the offline tick kept and the waiting note gone. This matches the assumption that no service worker runs under Lockdown Mode, though the screenshots don't prove that is the cause. So the offline note now says to keep the page open until there is signal.

## Not built yet
Nested open lists under the menu entry, shared items across templates, a "learn the order from ticks" mode.

## Try it on an iPhone with Lockdown Mode on (about 3 minutes)
1. Open the app, tap the menu, tap **Lists**. Tap **+ New template**, name it "Test store", add three items (type, then Add), tap **Save template**.
2. Tap **Create list** on it, tick two items, type an extra item and tap Add, then **Save list**.
3. On the list, tick one item. Switch on **Airplane Mode**, tick another item: the page says it is offline and the item stays ticked.
4. Switch Airplane Mode off, wait a few seconds, reload the page: both ticked items are still ticked. (If not, tell the chief of staff what you saw.)
5. Optional: with Airplane Mode on, close the app and reopen it from the Home Screen. It probably cannot load. That is the limit described above; please say what happens.
