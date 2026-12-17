# Pinlock testnet replay

Run: 2026-12-17T16:44:16.361Z · network: testnet · script: `scripts/replay-testnet.mjs`

- vault-demo: [CCY5REFIVHBAYWCLQXWJFZ4ZFUAH5OLSVMVHSYKQL5VI6IBYRQNO25LS](https://stellar.expert/explorer/testnet/contract/CCY5REFIVHBAYWCLQXWJFZ4ZFUAH5OLSVMVHSYKQL5VI6IBYRQNO25LS)
- PLD token (SAC): [CATBGUJCKULHSVSIV5G5VN42SJCKE6HGNHVI7P7UCQZWO4W3EFHLGW5T](https://stellar.expert/explorer/testnet/contract/CATBGUJCKULHSVSIV5G5VN42SJCKE6HGNHVI7P7UCQZWO4W3EFHLGW5T)
- oracle: [CATPSTYSVF2XJSLZHNDJGDUONQC4N6RD3WTA26PT7Y5AKQYJPMXPIKR6](https://stellar.expert/explorer/testnet/contract/CATPSTYSVF2XJSLZHNDJGDUONQC4N6RD3WTA26PT7Y5AKQYJPMXPIKR6) (v1 `7e30ee1a5873…` → v2 `f262da545c0d…`)
- governance: `GBWFMMYSLGLR5DGZBPI5SLA454EEMKLBE7X6BTW7MQ4BSI5HSVORA5LX` · user: `GADBKAVN6YTCGS45SUKKS7IUFWBF62VB5XRHW2EPROO6JB7M3FIEOFGY`

| Step | What happened | Result | Tx |
|---|---|---|---|
| setup | upload oracle v1 code (7e30ee1a5873) | SUCCESS | [f106dafa00…](https://stellar.expert/explorer/testnet/tx/f106dafa00d68a7e3c72ce13c96b617752b4b222b4f1dc2dda31156bb84acd78) |
| setup | upload oracle v2 code (f262da545c0d) | SUCCESS | [70a7a62122…](https://stellar.expert/explorer/testnet/tx/70a7a62122ee276ed7d146c37725e8d223ed31be1342d6981248f62157353258) |
| setup | upload vault-demo code (a302e4a64f14) | SUCCESS | [0ef5e1e935…](https://stellar.expert/explorer/testnet/tx/0ef5e1e93553f62162a684e33050dbdbdb900c715caabd42b490b867264c98a9) |
| setup | deploy oracle (v1, rate 100) (CATPSTYSVF2XJSLZHNDJGDUONQC4N6RD3WTA26PT7Y5AKQYJPMXPIKR6) | SUCCESS | [2b0d101558…](https://stellar.expert/explorer/testnet/tx/2b0d10155875e1534ba51194e80fc27d48e2cf31afd32c1eb17ebcece1f59f6d) |
| setup | deploy PLD asset contract (SAC) (CATBGUJCKULHSVSIV5G5VN42SJCKE6HGNHVI7P7UCQZWO4W3EFHLGW5T) | SUCCESS | [f90b6d0aec…](https://stellar.expert/explorer/testnet/tx/f90b6d0aec0a5ec7726776941d9912f6c8bcb5faf734995dd53ef5a90c859f21) |
| setup | user trusts PLD | SUCCESS | [710387ba88…](https://stellar.expert/explorer/testnet/tx/710387ba88c3179231d6d249b9d4b583213068d2e15a808e749292b0b91c7882) |
| setup | mint 1000 PLD to user | SUCCESS | [2b3fa68e05…](https://stellar.expert/explorer/testnet/tx/2b3fa68e05b666495fb982acbbb130845f421685a9f68af8973855cc68ef3042) |
| setup | deploy vault-demo (delay 60s) (CCY5REFIVHBAYWCLQXWJFZ4ZFUAH5OLSVMVHSYKQL5VI6IBYRQNO25LS) | SUCCESS | [d673f5766e…](https://stellar.expert/explorer/testnet/tx/d673f5766eccc6304ae737801f3ea5a94e941376bd9a7cf8cecc6bb964a63d93) |
| setup | governance pins token + oracle | SUCCESS | [771c8e205f…](https://stellar.expert/explorer/testnet/tx/771c8e205f04ae22a4e08cdd10d1bbf6e65ec4c5d7a52842ad1b5116a7a5d6a9) |
| 1 | deposit 100 PLD: accepted (value 100) | SUCCESS | [597742809b…](https://stellar.expert/explorer/testnet/tx/597742809b26b1cc94e52899fc8d885487c059ef32827d63a2ecf8df994a6441) |
| 2 | oracle upgraded to v2 (rate now 105) | SUCCESS | [cc76977e6a…](https://stellar.expert/explorer/testnet/tx/cc76977e6ad15ac3131221d477e15bcc3757e6a2ea4bd99ebadfaaf744c5714b) |
| 3 | deposit 100 PLD: REFUSED on-chain (Error(Contract, #7007) CodeChanged via the failed tx's own diagnostic events; user PLD 900 -> 900) | FAILED | [160a247de1…](https://stellar.expert/explorer/testnet/tx/160a247de112b18c6c1aab99ecf50b4c7f2dfdc568c51e105c14f5a54b96d284) |
| 4 | withdraw 50 PLD: accepted | SUCCESS | [5602450817…](https://stellar.expert/explorer/testnet/tx/5602450817627269d18eb374a36ec13af5a604ae7211c10ec1af0cba8c8b32cf) |
| 5 | governance queue_observed(oracle) (accepted from ledger time 1797525989) | SUCCESS | [4b1357d8ef…](https://stellar.expert/explorer/testnet/tx/4b1357d8efbeaf20271f16555d7d80d8035033de4ed2dc7ec28ac8b9f297111f) |
| 6 | deposit 100 PLD: accepted (re-pin promoted) (value 105) | SUCCESS | [22ed8594b2…](https://stellar.expert/explorer/testnet/tx/22ed8594b26c26c4f288f17c89c3e31f2fb4d7e9b8c218cffafc4a93b86766da) |

Step 3 was built and simulated before the upgrade (while it would succeed), signed, then submitted after the upgrade. The network executed it and it failed with `Error(Contract, #7007)` = `CodeChanged` (read from the failed tx's own diagnostic events). The user's PLD balance was unchanged.
