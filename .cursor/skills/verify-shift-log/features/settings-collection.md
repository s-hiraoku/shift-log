# Settings collection and history delete

Settings is where a user turns ShiftLog on or off, pauses collection, and permanently deletes history. Capture badges on this page stay off (`screenshots`, `screen_recording`, `microphone`, `system_audio`, `full_keylog`).

## Sub-features

- `settings-load` shows the three collection checkboxes from the current permissions.
- `settings-save` persists checkbox changes via `保存` and status `保存しました`.
- `settings-pause` sets `paused` without clearing `enabled` / `memories_enabled`.
- `settings-delete-all` removes every window and memory through `全部`.
- `settings-delete-last-day` removes rows whose `window_end` overlaps the last rolling 24 hours through `一日`.
- `settings-privacy-badges` keep showing capture off and `private_browsing: permanently excluded`.

## How to get to it (user POV)

- Choose nav `設定` or the home link `設定へ`.
- Toggle `ShiftLog を有効化`, `Memories 相当を有効化（必須）`, or `一時停止（メニューバー / コントロールセンター相当）`, then `保存`.
- Under `履歴削除`, choose `直近十分`, `一時間`, `一日`, or `全部`.

## Driving it with the ShiftLog helpers

Preconditions:

- Doctor reports healthy isolated origins.
- For delete proof, seed first (`home-enable-and-seed` or Settings `デモデータを投入`) so there is something to remove.

- **Open settings.** Run `node helpers/browser.mjs goto /settings`. Do not treat a bare `wait --text "設定"` as ready — that matches the nav link. Wait for body content such as `screenshots: off` and `private_browsing: permanently excluded` (and/or `履歴削除`), and confirm `読み込み中…` is gone.
- **Enable both flags.** Run `node helpers/browser.mjs check --text "ShiftLog を有効化" --checked true` and `check --text "Memories 相当を有効化（必須）" --checked true`. Run `click --text "保存"`. Wait for `保存しました`.
- **Confirm save.** Run `curl -sS -H "Authorization: Bearer $SHIFTLOG_API_TOKEN" "$SHIFTLOG_API_ORIGIN/v1/permissions"`. `enabled` and `memories_enabled` are `true`. Reload `/` and expect badge `収集オン`.
- **Pause.** Return to `/settings`. Run `check --text "一時停止（メニューバー / コントロールセンター相当）" --checked true` and `click --text "保存"`. Permissions show `paused: true` while the two enable flags stay true. Home badge stays `収集オン` (ready is enable+memories, not pause).
- **Unpause.** `check --text "一時停止（メニューバー / コントロールセンター相当）" --checked false` and `保存`. `paused` is `false`.
- **Delete last 10 minutes.** After a seed, on `/settings` run `click --text "直近十分"`. Status is `削除完了: windows=N, memories=N` (N ≥ 1). Timeline keeps `Code / Chrome — 10分サマリ` and `Terminal / Slack — 10分サマリ`, and drops `Safari — 10分サマリ`.
- **Delete last day.** Then `click --text "一日"`. Status is `削除完了: windows=N, memories=N`. The remaining demo rows disappear. `一日` is a rolling 24 hours, not a calendar day; every demo window is under an hour old. If `last_day` were still 24 minutes, Code (`window_end` ~30 minutes ago) would remain.
- **Delete all.** Re-seed if the timeline is already empty, then `click --text "全部"`. Status is `削除完了: windows=N, memories=N` with N ≥ 1. `GET /v1/timeline` is `{"items":[],"next_cursor":null}`. `/timeline` shows `まだ記憶がありません。収集を有効化して窓をアップロードしてください。`
- **Proof.** Screenshot of Settings after save (badges + `保存しました`) and the timeline empty state after `全部`, plus the permissions/timeline JSON. Feature id `settings-collection`.

## Gotchas

- Checkbox labels wrap a `<span class="row">`. Click the label text via `check --text`, not coordinates.
- `保存` and `デモデータを投入` are both unlabeled `button`s. Match on exact visible text.
- History delete is immediate and has no confirm dialog. Prefer `全部` on a disposable instance. Scoped deletes keep a row when `window_end` is before the cutoff (overlap on interval end, not `window_start`). Demo rows start ~40 / ~25 / ~12 minutes ago and each lasts 10 minutes, so `直近十分` removes Safari (`~12 min`) and leaves Code / Terminal. `一日` is the same overlap rule over a rolling 24 hours (`last_day`), so it then clears Code / Terminal. Do not treat `一日` as midnight-to-now.
- Enabling collection without `Memories 相当を有効化（必須）` still shows `デフォルトオフ` on home.
- Nav label `設定` is present on every page. Waiting only for that string can click before the Settings form has left `読み込み中…`.
- Do not treat the static `screenshots: off` badges as proof that a toggle saved; they never change.
- `POST /v1/history/delete` with a scope other than `last_10_minutes`, `last_hour`, `last_day`, or `all` (for example `{"scope":"forever"}`) returns HTTP 400. The JSON body has `error` `invalid_request` and an `issues` array. The four buttons send those four scopes and still finish with `削除完了`.
