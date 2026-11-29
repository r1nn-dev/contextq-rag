# 질문 일반화 측정 — expand-tau-old

| 지표 | 값 |
| --- | --- |
| `tau` | langchain_v03 0.29, langchain_v1x 0.3687 |
| `top_k` | 8 |
| `gen_hit5` | 11/24 |
| `gen_hit8` | 12/24 |
| `gen_false_block` | 0/24 |
| `gen_oos_blocked` | 0/12 |
| `gen_hit5_by_version` | langchain_v03 7/12, langchain_v1x 4/12 |
| `gen_hit5_by_form` | identifier 1/3, korean_only 10/21 |
| `v1_hit5` | 31/40 |
| `v1_fpr_nc` | langchain_v03 0/20, langchain_v1x 0/20 |
| `v1_recall_nc` | langchain_v03 1/9, langchain_v1x 1/9 |
| `tau_rule` | langchain_v03 0.6247 (FPR 1/20, Recall 9/9), langchain_v1x 0.5477 (FPR 1/20, Recall 6/9) |
| `active_runs` | langchain_v03 6, langchain_v1x 10 |
| `query_expansion` | True |
