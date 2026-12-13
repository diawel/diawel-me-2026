---
title: lucimoリモコン
summary: 天井照明の2.4GHzリモコンを再現して、スマホから操作する
pinned: true
status: 一区切り
tags: [電子工作]
started: 2026-06-03
repositories:
  - https://github.com/diawel/lucimo
---
## しくみ

照明のリモコンが送る2.4GHzの信号を読み取り、同じものをESP32から送っています。

- 電源の入り切り
- 明るさと色温度
