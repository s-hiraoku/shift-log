# samwise の台帳

このリポジトリに安全策がそろっているかを、正しさの 7 層に沿って 1 行ずつ確かめる表です。`check` はリポジトリの最上位で動かすシェルの 1 行で、終了コード 0 なら `pass` です。表の中の `\|` は `|` と読み替えて実行します。

- 層: 1 形（型と境界）、2 静的解析、3 テスト、4 形式手法、5 実行時、6 フィードバックループ、7 エージェントの判断
- `fail` は安全策がまだ無いという意味で、今動いているものが壊れているという意味ではありません。
- `manual` はコマンドで確かめられない行です。

| id | layer | row | check | status | note |
| --- | --- | --- | --- | --- | --- |
| ts-strict | 1 | どのパッケージも、strict と noUncheckedIndexedAccess を有効にした共通の設定を継いでいる | `grep -q '"strict": true' tsconfig.base.json && grep -q '"noUncheckedIndexedAccess": true' tsconfig.base.json && for f in $(git ls-files '*/tsconfig.json'); do grep -q '"extends": "../../tsconfig.base.json"' $f && ! grep -qE '"(strict\|noUncheckedIndexedAccess)": *false' $f \|\| exit 1; done` | pass |  |
| type-check-ci | 2 | 全パッケージの型検査が CI で動く | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'run: pnpm typecheck' && for f in $(git ls-files '*/package.json'); do node -e 'process.exit(/tsc /.test(require("./"+process.argv[1]).scripts.typecheck)?0:1)' $f \|\| exit 1; done` | pass |  |
| type-check-tests | 2 | テストのコードも、すべてのパッケージで型検査の対象に入っている | `! for f in $(git ls-files '*/tsconfig.json'); do tr -d '\n ' < $f; echo; done \| grep -qE '"exclude":\[[^]]*\.test\.ts'` | fail | services/api と services/mcp はテストを外している。いま対象に入れると services/api に 42 件出る。 |
| lint-ci | 2 | ESLint か Biome の lint が CI で動く | `{ grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml; node -p 'const s=require("./package.json").scripts;[s.test,s.typecheck].join("\n")'; } \| grep -qE '\b(eslint\|biome\|oxlint)\b\|pnpm (run )?lint'` | fail | 各パッケージの lint は tsc だけで、CI でも動いていない。コードに eslint-disable が 3 か所残っているが、読む道具が無い。 |
| unused-code | 2 | 使われていないコードと依存パッケージの検出が CI で動く | `{ grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml; node -p 'const s=require("./package.json").scripts;[s.test,s.typecheck].join("\n")'; } \| grep -qE '\b(knip\|ts-prune\|ts-unused-exports)\b'` | fail |  |
| env-guards | 2 | 環境変数を生のまま数値や URL として読まない検査が通り、CI でも動く | `node --test scripts/no-raw-env-number.test.mjs scripts/no-raw-env-origin.test.mjs >/dev/null && grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'run: node --test scripts/\*\.test\.mjs'` | pass |  |
| review-request-head | 2 | レビュー依頼の重複判定は HEAD の SHA で行い、コミット日時では行わない | `node --test scripts/review-request-head.test.mjs >/dev/null` | pass | #171 はコミット日時で依頼済みを判定し、日時取得に失敗すると過去の依頼で現 HEAD のレビューを省略した。 |
| tests-ci | 3 | 全パッケージのテストが CI で動く | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'run: pnpm -r run test' && for f in $(git ls-files '*/package.json'); do node -e 'process.exit(require("./"+process.argv[1]).scripts.test==="vitest run"?0:1)' $f \|\| exit 1; done` | pass |  |
| e2e-ci | 3 | API と Web を起動し、ブラウザで画面を操作するテストが CI で動く | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'playwright test\|verify-shift-log/helpers'` | pass | `apps/web/e2e/`。MCP とエージェント向け API は対象外で、verify-shift-log スキルで確かめる。 |
| postgres-tests | 3 | Postgres の保存先を、本物の Postgres を使って CI で確かめる | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'image: *["]?postgres' \|\| grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'pglite\|testcontainers'` | fail | 公開版の API は Postgres が必須。 |
| property-tests | 3 | 秘密情報のマスクを、性質ベースのテストか fuzzing で確かめる | `git grep -qE 'from .(fast-check\|@fast-check/vitest)' -- 'packages/schema/src/redact*.test.ts'` | fail |  |
| mutation-tests | 3 | 変異テストが CI で動く | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE '\bstryker\b'` | fail |  |
| retention-model | 4 | 生イベントが 48 時間を超えて残らないことを、受信、削除、要約のどの順番でも成り立つと CI が確かめる（有界な全数探索かモデル検査） | `git grep -qE 'services/api\|retention\|purge' -- '*.tla' '*.qnt' '*.als' '*.lean' '*.dfy' '*verify[_-]invariants.*' && grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'tlc\|quint\|alloy\|lake \|dafny\|verify[_-]invariants'` | fail | 今は例を挙げたテストだけ。 |
| fail-closed-start | 5 | トークンが未設定なら、API は 2 つの入口（server.ts と vercel.ts）のどちらでも起動を拒む（開発用の SHIFTLOG_ALLOW_INSECURE_DEV=1 のときを除く） | `for f in services/api/src/server.ts services/api/src/vercel.ts; do grep -q '^ *assertAuthConfigured();' $f \|\| exit 1; done && git grep -q 'assertAuthConfigured' -- services/api/src/middleware/auth.test.ts` | pass | 起動を拒む動き自体は、auth.test.ts が開発用の変数を消した状態で確かめる。 |
| wake-dispatch-independent | 5 | ワーカー PR の終了時、実装と PR の世話の起床通知は、一方が失敗してももう一方を送る | `node --test scripts/garden-wake-dispatch.test.mjs >/dev/null` | pass | #174 は最初の gh api が失敗するとループが止まり、もう一方を送らなかった。生成元は garden #154 で直したが、この repo の生成ファイルは作り直されていなかった。 |
| request-id | 5 | API の監査の記録と 500 エラーの記録を、リクエスト ID でつなげる | `grep -qiE 'request-?id' services/api/src/app.ts && grep -qiE 'request-?id' services/api/src/lib/audit.ts` | fail |  |
| same-command | 6 | CI の検査をすべて動かす 1 つの pnpm スクリプトがあり、CI も同じものを使う | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'run: pnpm (run )?verify$' && node -e 'const s=require("./package.json").scripts.verify??"";process.exit(["pnpm --filter @shift-log/schema build","pnpm -r run test","node --test scripts/*.test.mjs","pnpm typecheck"].every(c=>s.split(/ *&& */).includes(c))?0:1)'` | fail | スクリプトの名前は verify とする。今は 4 つのコマンドを別々に打つ。 |
| build-ci | 6 | 全パッケージの本番ビルド（Next.js を含む）が CI で動く | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'run: pnpm (build\|-r run build)$'` | fail | CI がビルドするのは packages/schema だけ。 |
| tray-ci | 6 | デスクトップの tray（Rust）が CI でビルドできる | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'cargo build' && grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'apps/desktop/tray'` | fail |  |
| tray-lockfile | 6 | tray の Cargo.lock がコミットされている | `git ls-files --error-unmatch apps/desktop/tray/Cargo.lock >/dev/null 2>&1` | fail |  |
| locked-install | 6 | CI の依存パッケージが lockfile どおりに入る | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'run: pnpm install --frozen-lockfile$'` | pass |  |
| main-ci | 6 | マージした後の main でも CI が動く | `P=$(sed -n '/^  push:/,/^ \{0,2\}[a-z_]*:/p' .github/workflows/ci.yml) && [ -n "$P" ] && ! echo "$P" \| grep -qE '^    (paths\|tags\|branches-ignore)' && { ! echo "$P" \| grep -q '^    branches:' \|\| echo "$P" \| grep -qE '[^[:alnum:]_./-]main([^[:alnum:]_./-]\|$)'; }` | pass |  |
| node-version-source | 6 | CI の Node.js の版を .nvmrc から読む（workflow に版を直接書かない） | `! grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE '^ *node-version: *.?[0-9]' && grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'node-version-file: *.?\.nvmrc'` | fail | ci.yml に 26 と書いてある。 |
| spec-node-version | 6 | 承認済みの仕様に書いた Node.js の版が .nvmrc と同じ | `grep -q "Node.js $(cut -d. -f1 .nvmrc \| tr -d v) 系" docs/specs/shift-log.md` | fail | 仕様は 24 系、.nvmrc は 26。仕様の変更はオーナーの承認が要る。 |
| actions-pinned | 6 | GitHub Actions がすべてコミット SHA で固定されている | `! grep -hE '^ *(- )?uses: ' .github/workflows/*.yml \| grep -vE 'uses: \./\|@[0-9a-f]{40}( \|$)' \| grep -q .` | fail |  |
| job-timeouts | 6 | このリポジトリの workflow に書いた job すべてに時間の上限がある | `for f in .github/workflows/*.yml; do [ "$(grep -c '^ *runs-on:' "$f")" -le "$(grep -c '^    timeout-minutes:' "$f")" ] \|\| exit 1; done` | pass | garden.yml が呼ぶ再利用 workflow の中の job は、別のリポジトリにあるので確かめていない。 |
| continue-eval-ci | 6 | 「続きやって」の並び順の eval（無料で決定的）が CI で動く | `grep -hvE '^ *(#\|(- )?name:\|(- )?(run: *)?echo )' .github/workflows/*.yml \| grep -qE 'eval:continue'` | fail |  |
| agent-entry | 7 | エージェント向けの入口（AGENTS.md か CLAUDE.md）があり、push の前に動かすコマンドが書いてある | `cat AGENTS.md CLAUDE.md 2>/dev/null \| grep -q 'pnpm '` | fail |  |
| verify-skill-contract | 7 | 検証スキルの説明が、API の実際の約束と食い違わない | `node --test scripts/verify-skill-contract.test.mjs >/dev/null` | pass |  |
| summary-eval | 7 | 10 分サマリの LLM の eval が、今のプロンプトとモデルで合格している | manual | manual | 有料なので、オーナーが頼んだときに eval-shift-log スキルで動かす。 |

## 調査の記録

- 2026-12-23: 初回の調査。28 行を追加した（pass 9、fail 18、manual 1）。すべての check を 2 回ずつ実行した。pass の行は、写しの中で安全策を外すと fail になることを、fail の行は、写しの中で安全策を足すと pass になることを確かめた。
- 2026-12-25: 画面テスト（Playwright）を CI に足し、e2e-ci を pass にした。
- 2026-12-25: #171 のレビュー依頼判定を HEAD SHA に直し、同じ判定がコミット日時に戻らない検査を足した。
- 2027-01-01: #174 の起床通知を、一方の送信失敗でもう一方を止めない形に直し、同じ止まり方が戻らない検査を足した。
