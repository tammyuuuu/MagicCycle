# -*- coding: utf-8 -*-
"""
全局配置
========
所有可调参数集中在这里：监测哪些 ETF、交易费用、回测起始资金、数据缓存等。
改这里即可，无需改动其他代码。
"""

# ------------------------- 监测标的 -------------------------
# AkShare 东方财富源使用 6 位 ETF 代码。需要新增监测标的时在此追加一行即可。
TARGET_ETFS = [
    {"code": "513500", "name": "博时标普500ETF", "index": "标普500", "asset_type": "broad_etf", "strategy_mode": "us_monthly_trend", "premium_notice": {"date": "2026-09-30", "source": "https://www.bosera.com/column/infoDetail.do?classid=00020002000200020002&infoid=2976810"}},
    {"code": "513100", "name": "国泰纳指100ETF", "index": "纳斯达克100", "asset_type": "broad_etf", "strategy_mode": "us_monthly_trend", "premium_notice": {"date": "2026-09-30", "source": "https://epaper.cs.com.cn/zgzqb/html/2026-09/30/nw.D110000zgzqb_20260930_1-B044.htm"}},
    {"code": "518850", "name": "华夏黄金ETF", "index": "黄金", "asset_type": "macro_asset", "subtype": "gold"},
    {"code": "510300", "name": "沪深300ETF", "index": "沪深300", "asset_type": "broad_etf", "strategy_mode": "broad_individual", "broad_strategy": "value_confirmed_exit"},
    {"code": "510500", "name": "中证500ETF", "index": "中证500", "asset_type": "broad_etf", "strategy_mode": "broad_individual", "broad_strategy": "trend16_pullback8"},
    {"code": "588000", "name": "科创50ETF",  "index": "科创50", "asset_type": "broad_etf", "strategy_mode": "broad_individual", "broad_strategy": "trend16_buffer2_daily"},
    {"code": "588170", "name": "科创半导体ETF华夏",
     "index": "上证科创板半导体材料设备主题",
     "strategy_type": "industry", "asset_type": "sector_etf",
     "strategy_mode": "sector_timing",
     "industry_profile": {"exit_rule": "R_20_10_8_14_0.5_8_2_first_now_wait5"}},
    # 其他常用宽基（按需放开注释）：
    # {"code": "510050", "name": "上证50ETF",   "index": "上证50"},
    # {"code": "159915", "name": "创业板ETF",   "index": "创业板指"},
    # {"code": "512100", "name": "中证1000ETF", "index": "中证1000"},
]

# ------------------------- 回测参数 -------------------------
INIT_CAPITAL     = 100_000    # 初始资金（元）
FEE_RATE         = 0.0001     # 佣金费率（默认万 1，ETF 无印花税）
MIN_FEE          = 5.0        # 单笔最低佣金（元）
SLIPPAGE         = 0.0        # 滑点（相对成交价的比例，0 = 不考虑）
LOT_SIZE         = 100        # ETF 一手 = 100 份

DEFAULT_START    = "20150101" # 回测默认开始日期（YYYYMMDD）
DEFAULT_END      = "20500101" # 回测默认结束日期（YYYYMMDD）
ADJUST           = "qfq"      # 复权方式：qfq 前复权 / hfq 后复权 / "" 不复权

# ------------------------- 数据缓存 -------------------------
CACHE_DIR        = "data_cache"  # 本地缓存目录（.csv）
# 缓存新鲜度不再看文件修改时间，而是看“缓存里的最后一条数据日期”：
#   已包含最近一个应已收盘的交易日 -> 直接用本地缓存；
#   否则自动从缓存末尾增量拉取（见 data_fetcher._cache_is_current）。

# ------------------------- 每日监测 -------------------------
MONITOR_LOOKBACK = 400        # 监测时至少保证的交易日 K 线数量
