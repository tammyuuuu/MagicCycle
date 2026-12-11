# 三项行业策略发布复核

参数取自 MagicCycle-Actions-Test 本地研究 `sector_timing/results/cycle_draft.json`。规则计算沿用 `engine.py::Market.flags` 和 `decision.py::run`，账户模拟沿用 `engine.py::Market.run`。冻结来源、文件摘要及结果见 `monitor_release/sector_timing.json`。发布回归逐日核对三项研究信号、理论仓位、模拟冷却与模拟成交指令。短线模拟账户独立计算，市场信号使用同日行情。

半导体材料设备用腾讯前复权 588170 收盘发出信号，024418 近一年用实盘联接净值模拟。近三年、近五年沿用 Test 的 950125 指数代理。通信用腾讯前复权 515880 收盘，有色用东方财富 004433 含现金分红再投资序列。

2026-12-11 起按当天收盘条件出提醒。切换前的研究信号只用于复核。本机按实际仓位、已确认清仓和在途记录计算个人提示。
