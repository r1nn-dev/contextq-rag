# 질문 일반화 측정 — expand-tau-new

| 지표 | 값 |
| --- | --- |
| `tau` | langchain_v03 0.6247, langchain_v1x 0.5477 |
| `top_k` | 8 |
| `gen_hit5` | 11/24 |
| `gen_hit8` | 12/24 |
| `gen_false_block` | 12/24 |
| `gen_oos_blocked` | 9/12 |
| `gen_hit5_by_version` | langchain_v03 7/12, langchain_v1x 4/12 |
| `gen_hit5_by_form` | identifier 2/3, korean_only 9/21 |
| `v1_hit5` | 32/40 |
| `v1_fpr_nc` | langchain_v03 3/20, langchain_v1x 1/20 |
| `v1_recall_nc` | langchain_v03 9/9, langchain_v1x 6/9 |
| `tau_rule` | langchain_v03 0.5937 (FPR 1/20, Recall 7/9), langchain_v1x 0.5477 (FPR 1/20, Recall 6/9) |
| `active_runs` | langchain_v03 6, langchain_v1x 10 |
| `query_expansion` | True |
