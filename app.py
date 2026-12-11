# -*- coding: utf-8 -*-
"""
网页版工具（Flask 本地服务）
============================
- 在网页里以「满足(条件) → 执行(操作)」的方式录入你的买卖规则；
- 一键跑“条件定投回测”，看收益结果；
- 打开网页即可看“今日买卖提醒”，可填上你的实际持仓做精确判断。

启动： python app.py
然后浏览器打开 http://127.0.0.1:5000
"""

import valuation_data
import base64
import io
import json
import os

import pandas as pd
from flask import Flask, jsonify, render_template, request, send_from_directory

import config as cfg
import data_fetcher as fetcher
import dca
import alerts
import industry_strategy
import strategies
from asset_states import STATE_CATALOG, render_today_categories, DISPLAY_STATUS_MAP
from dca import DCA_DEFAULTS, DEFAULT_SELL_RULES

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
RULES_PATH = os.path.join(BASE_DIR, "rules.json")
RESULTS_DIR = os.path.join(BASE_DIR, "results")
os.makedirs(RESULTS_DIR, exist_ok=True)

app = Flask(__name__)
app.config["JSON_AS_ASCII"] = False

# 服务内存中的行情缓存（避免每次请求都联网；东财源不可达时会自动切新浪）
_DATA = {}


def _get_df(code: str, force: bool = False) -> pd.DataFrame:
    df = _DATA.get(code)
    if force or df is None or df.empty:
        df = fetcher.fetch_etf_daily(code, start="20100101", end="20500101")
        _DATA[code] = df
    return df


def _load_saved():
    """读取上一次保存的规则（若存在）。"""
    if os.path.exists(RULES_PATH):
        try:
            with open(RULES_PATH, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return None
    return None


def _analyze_item(df, item, params=None, rules=None):
    if item.get("strategy_type") == "industry":
        return industry_strategy.analyze_latest(df.tail(1400), item.get("industry_profile"))
    return alerts.analyze_latest(df.tail(1400), params, sell_rules=rules)


def _as_plain(o):
    """把 numpy 标量转成 JSON 可用类型。"""
    if isinstance(o, dict):
        return {k: _as_plain(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_as_plain(x) for x in o]
    if hasattr(o, "item"):
        return o.item()
    return o


@app.route("/")
def index():
    import monitor_universe as watch
    data=watch.loaded()
    return render_template("index.html", monitor_signals=watch.sector_summaries(data), monitor_study=watch.research_details(), monitor_product_html={a["exchange_etf"]:watch.product_info(a,data) for a in watch.ASSETS.values() if a["exchange_etf"] in watch.LEGACY}, asset_state_catalog=STATE_CATALOG, asset_state_map=DISPLAY_STATUS_MAP, today_categories=render_today_categories(), investment_script=__import__("correlation_data").investment_script())


@app.get("/ocr/<path:name>")
def local_ocr_asset(name):
    # Windows registry MIME settings can classify .js as text/plain. Workers
    # require a JavaScript media type when loading their WebAssembly bootstrap.
    media = "application/javascript" if name.endswith(".js") else "application/octet-stream"
    return send_from_directory(os.path.join(BASE_DIR, "docs", "ocr"), name, mimetype=media)


@app.route("/api/account-nav")
def api_account_nav():
    from account_nav import build_snapshot
    return jsonify(build_snapshot(refresh=True))


@app.get("/market_nav.json")
def public_market_nav():
    from market_nav import update
    return jsonify(update())


@app.route('/api/msft-monitor')
def api_msft_monitor():
    from msft_monitor import refresh, render
    snapshot, error = refresh()
    return jsonify({'html': render(snapshot, error), 'error': bool(error)})


@app.route('/api/nvda-monitor')
def api_nvda_monitor():
    from nvda_monitor import refresh, render
    snapshot, error = refresh()
    return jsonify({'html': render(snapshot, error), 'error': bool(error)})


@app.route('/api/aapl-monitor')
def api_aapl_monitor():
    from aapl_monitor import refresh, render
    snapshot, error = refresh()
    return jsonify({'html': render(snapshot, error), 'error': bool(error)})


@app.route("/api/state")
def api_state():
    return jsonify(_as_plain({
        "defaults": DCA_DEFAULTS,
        "sell_rules": DEFAULT_SELL_RULES,
        "etfs": cfg.TARGET_ETFS,
        "saved": _load_saved(),
        "params_label": {  # 供前端展示的中文名
            "hist_window": "历史极值/最大涨幅窗口(交易日)",
            "percentile_window": "分位点窗口(交易日)",
            "vol_window": "日均波动窗口(交易日)",
            "a_cut": "A 跌幅阈值(×最大涨幅)",
            "p_low": "B 分位点阈值(%)",
            "gain_trigger": "C 涨幅阈值(×最大涨幅)",
            "p_high": "D 分位点阈值(%)",
            "dd_mult": "E 回撤倍数(×日均波动)",
            "amount_ab": "定投金额-A且B(元)",
            "amount_a": "定投金额-仅A(元)",
            "amount_b": "定投金额-仅B(元)",
            "initial_cash": "定投资金池(元)",
            "fee_rate": "佣金费率",
            "min_fee": "最低佣金(元)",
            "lot": "最小买入单位(份)",
        },
        "rule_actions": [
            {"value": "clear", "label": "清仓(全部卖出)"},
            {"value": "trim_half", "label": "卖出50%仓位"},
            {"value": "pause", "label": "暂停定投(持有观望)"},
        ],
        "rule_conditions": [
            {"value": "A", "label": "A 跌幅足够深"},
            {"value": "B", "label": "B 分位点低"},
            {"value": "C", "label": "C 涨幅足够大"},
            {"value": "D", "label": "D 估值过热"},
            {"value": "E", "label": "E 高位回撤保护"},
        ],
    }))


@app.route("/api/save", methods=["POST"])
def api_save():
    payload = request.get_json(force=True) or {}
    with open(RULES_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    return jsonify({"ok": True, "path": RULES_PATH})


def _load_data(etf: str) -> pd.DataFrame:
    item = next((e for e in cfg.TARGET_ETFS if e["code"] == etf), None)
    if item is None:
        raise ValueError(f"未知 ETF：{etf}")
    frame = _get_df(item["code"])
    if item.get("subtype") == "gold":
        from gold_quotes import update
        item = {**item, "gold_closes": update(frame.index)}
    return frame, item


@app.route("/api/backtest", methods=["POST"])
def api_backtest():
    body = request.get_json(force=True) or {}
    etf = body.get("etf", "510500")
    params = body.get("params") or {}
    rules = body.get("sell_rules") or DEFAULT_SELL_RULES
    start = body.get("start", "20160101")
    try:
        from sector_timing_strategy import SPECS, RELEASE
        if isinstance(etf,str) and etf in SPECS and body.get('version') in (None,SPECS[etf]['selected']):
            year=str(body.get('years', 5))
            row=next((r for r in RELEASE['experiments'] if r['rule']==SPECS[etf]['selected'] and r['window']==year),None)
            if not row:
                return jsonify({'error':'可查看近1、3、5年锁定回测'}),400
            return jsonify(dict(ok=True,etf=etf,name=SPECS[etf]['name'],engine=row['rule'],mode='backtest',
                                strategy=dict(row,annual_pct=row['annual'],max_drawdown_pct=-row['drawdown'],
                                              orders=row['buys']+row['sells']),
                                period=f"{row['start']} ~ {row['end']}",events=[],chart=None))
        df, item = _load_data(etf)
        if etf in ("588000","588170"):
            if etf == "588000":
                from star50_event_strategy import ID, VERSION, OLD_VERSION, replay
                default = VERSION if item["broad_strategy"] == ID else OLD_VERSION
            else:
                from industry_strategy import RECLAIM_VERSION as VERSION, STRATEGY_VERSION as OLD_VERSION, replay
                default = item.get("industry_profile", {}).get("exit_rule", OLD_VERSION)
            version = body.get("version") or default
            if version not in (VERSION, OLD_VERSION):
                return jsonify({"error": "未知策略版本"}), 400
            result = replay(df, start or df.index[0], version)
            if result is None:
                return jsonify({"error": "所选区间没有可执行交易日"}), 400
            metrics, _, trades = result
            return jsonify(_as_plain(dict(ok=True, etf=etf, name=item["name"], strategy=metrics,
                                           mode="backtest", engine=version, events=trades[-30:][::-1],
                                           period=f"{metrics['start']} ~ {metrics['end']}", chart=None)))
        if item.get("asset_type") != "broad_etf" or item.get("strategy_mode") in ("us_monthly_trend", "broad_individual"):
            return jsonify({"error": "该标的不能套用宽基定投回测"}), 400
        if start:
            df = df[df.index >= pd.Timestamp(start)]
        if len(df) < 60:
            return jsonify({"error": f"数据不足（{len(df)} 条），请调整起始日期"}), 400

        strat, bench = dca.run_dca_backtest(df, params, sell_rules=rules)
        chart = None
        if body.get("plot"):
            tmp = os.path.join(RESULTS_DIR, "_web_dca.png")
            title = f"{etf} {item['name']} | 条件定投回测 | {df.index[0].date()} ~ {df.index[-1].date()}"
            dca.plot_dca(strat, bench, title, save_path=tmp)
            with open(tmp, "rb") as f:
                chart = "data:image/png;base64," + base64.b64encode(f.read()).decode()

        return jsonify(_as_plain({
            "ok": True,
            "etf": etf,
            "name": item["name"],
            "period": f"{df.index[0].date()} ~ {df.index[-1].date()}（{len(df)} 个交易日）",
            "strategy": strat.metrics,
            "benchmark": bench.metrics,
            "mode": "backtest",
            "engine": "legacy_etf_close_t_plus_1",
            "eligible_for_live_use": False,
            "events": strat.events[-30:][::-1],   # 最近 30 条，新的在前
            "chart": chart,
        }))
    except Exception as e:
        return jsonify({"error": f"{type(e).__name__}: {e}"}), 500


@app.route("/api/alerts", methods=["POST"])
def api_alerts():
    body = request.get_json(force=True) or {}
    params = body.get("params") or {}
    rules = body.get("sell_rules") or DEFAULT_SELL_RULES
    etf_arg = body.get("etf") or "all"
    etfs = [e for e in cfg.TARGET_ETFS
            if etf_arg == "all" or e["code"] == etf_arg]
    from monitor_universe import loaded, TIMING_SPECS, timing_summary
    etfs += [dict(code=code,name=spec['name'],index=spec['name'],strategy_mode='sector_timing')
             for code,spec in TIMING_SPECS.items() if code!='588170' and etf_arg in (code,'all')]
    market_cards = body.get('market_cards')
    data = loaded() if market_cards or any(i.get('strategy_mode')=='sector_timing' for i in etfs) else None
    out = []
    for item in etfs:
        try:
            if item.get('strategy_mode')=='sector_timing':
                code=item['code']
                summary=timing_summary(code,data['states'][code])
                out.append(dict(code=code,name=item['name'],index=item['index'],summary=summary,
                                asset_type='sector_etf',strategy_type='industry',text=summary['reason'],
                                rep=dict(date=summary['date'],close=summary['metrics']['price'])))
                continue
            df, item = _load_data(item["code"])
            summary = strategies.analyze_asset(df, valuation_data.attach_valuation(item, df.index[-1].date().isoformat()), overrides=params if item.get("asset_type") == "broad_etf" else None, sell_rules=rules)
            rep = summary["details"]["legacy"] or {"date": summary["date"], "close": summary["metrics"]["price"]}
            out.append({"code": item["code"], "name": item["name"],
                        "index": item["index"], "rep": rep, "summary": summary,
                        "asset_type": summary["asset_type"],
                        "signal_code": item.get("signal_code"),
                        "signal_name": item.get("signal_name"),
                        "strategy_type": item.get("strategy_type", "broad"),
                        "text": (summary["reason"] if item.get("asset_type") in ("macro_asset", "sector_etf") or item.get("strategy_mode") in ("us_monthly_trend", "broad_individual")
                                 else alerts.render_text(rep, f"{item['code']} {item['name']}"))})
        except Exception as e:
            out.append({"code": item["code"], "name": item["name"],
                        "error": f"{type(e).__name__}: {e}"})
    if market_cards:
        from monitor_universe import LEGACY
        from today_cards import render_asset
        for item in out:
            if item['code'] in LEGACY or item['code'] in TIMING_SPECS:
                item['market_html']=render_asset(item.get('summary') or dict(symbol=item['code'],status='error',date='',action='待更新',metrics={},details={}),data)
    return jsonify(_as_plain(out))


@app.route("/api/decide", methods=["POST"])
def api_decide():
    body = request.get_json(force=True) or {}
    if not isinstance(body, dict):
        return jsonify({"error": "请求体必须为 JSON 对象"}), 400
    params = body.get("params") or {}
    rules = body.get("sell_rules") or DEFAULT_SELL_RULES
    etf = body.get("etf")
    from monitor_universe import loaded, TIMING_SPECS, timing_summary
    if isinstance(etf,str) and etf in TIMING_SPECS:
        summary=timing_summary(etf,loaded()['states'][etf],
                               holding=bool(body['holding']) if 'holding' in body else None,
                               pending=bool(body.get('settlement_pending')),
                               last_exit_signal=body.get('last_exit_signal'))
        decision=dict(action=summary['status'],holding=summary['details']['holding'],buy_amount=None,
                      sell_advice=summary['reason'],buy_advice=summary['reason'])
        return jsonify(dict(ok=True, summary=summary, rep=None, decision=decision, name=summary['name']))
    # Reject unsupported input before data loading; computation failures remain 500.
    if not isinstance(etf, str) or not any(e["code"] == etf for e in cfg.TARGET_ETFS):
        return jsonify({"error": f"未知 ETF：{etf}"}), 400
    try:
        df, item = _load_data(etf)
        summary = strategies.analyze_asset(df, valuation_data.attach_valuation(item, df.index[-1].date().isoformat()), holding={"holding": body.get("holding", False), "current_return": body.get("current_return"), "avg_cost": body.get("avg_cost"), "position_ratio": body.get("position_ratio"), "stop_price": body.get("stop_price")}, overrides=params if item.get("asset_type") == "broad_etf" else None, sell_rules=rules)
        rep = summary["details"]["legacy"]
        if rep and item.get("asset_type") == "sector_etf":
            decision = industry_strategy.decide(rep, bool(body.get("holding", False)), body.get("current_return"))
        elif summary["asset_type"] == "broad_etf":
            decision = {"action": summary["status"], "holding": bool(body.get("holding", False)), "sell_advice": summary["reason"], "buy_advice": summary["reason"]}
        elif summary["asset_type"] == "macro_asset":
            decision = {"action": summary["status"], "holding": bool(body.get("holding", False)),
                        "sell_advice": summary["reason"], "buy_advice": summary["reason"],
                        "buy_signal": summary["status"] in ("buy","add"),
                        "fresh_add": summary["details"].get("fresh_add",False),
                        "strategy_version": summary["details"]["strategy_version"]}
        elif rep:
            decision = alerts.decide_today(rep, holding=bool(body.get("holding", False)), avg_cost=body.get("avg_cost"), current_return=body.get("current_return"), peak=body.get("peak"), sell_rules=rules)
        else:
            decision = {"action": summary["status"], "holding": bool(body.get("holding", False))}
        return jsonify(_as_plain({"ok": True, "summary": summary, "rep": rep, "decision": decision, "name": item["name"]}))
    except Exception as e:
        return jsonify({"error": f"{type(e).__name__}: {e}"}), 500


@app.route("/api/refresh", methods=["POST"])
def api_refresh():
    body = request.get_json(force=True) or {}
    etf = body.get("etf")
    if etf and etf != "all":
        item = next((e for e in cfg.TARGET_ETFS if e["code"] == etf), None)
        if item is None:
            return jsonify({"error": f"未知 ETF：{etf}"}), 400
        try:
            _get_df(item["code"], force=True)   # 强制重拉
            return jsonify({"ok": True, "msg": f"{etf} 已强制刷新"})
        except Exception as e:
            return jsonify({"error": f"{type(e).__name__}: {e}"}), 500
    return jsonify({"ok": True, "msg": "无需刷新"})


if __name__ == "__main__":
    import sys
    if sys.platform == "win32":
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
    print("*" * 56)
    print("*  宽基 ETF 监测与规则回测 网页版")
    print("*  请用浏览器打开： http://127.0.0.1:5000")
    print("*  Ctrl+C 停止服务")
    print("*" * 56)
    app.run(host="127.0.0.1", port=5000, debug=False)
