let appState = null;

function fmtNum(v, digits = 0) {
  return Number(v || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtYuan(v) {
  const n = Math.round(Number(v || 0));
  return `${n < 0 ? '-' : ''}¥${Math.abs(n).toLocaleString('zh-CN')}`;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 3600);
}

async function api(url, method = 'GET', body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '接口调用失败');
  return data;
}

function setupTabs() {
  const nav = document.getElementById('mainNav');
  nav.addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-btn');
    if (!btn) return;
    const tab = btn.dataset.tab;
    nav.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `tab-${tab}`);
    });
    if (appState) {
      renderCharts(appState);
    }
  });
}

function setupScenarioControls() {
  document.getElementById('waterBtns').addEventListener('click', async (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    await applyScenario({ waterPeriod: btn.dataset.water });
  });

  const bindSlider = (id, key, labelId) => {
    const slider = document.getElementById(id);
    slider.addEventListener('input', () => {
      const v = Number(slider.value);
      document.getElementById(labelId).textContent = `${v >= 0 ? '+' : ''}${v}%`;
    });
    slider.addEventListener('change', async () => {
      await applyScenario({ [key]: Number(slider.value) });
    });
  };

  bindSlider('loadShockSlider', 'loadShockPct', 'loadShockVal');
  bindSlider('inflowShockSlider', 'inflowShockPct', 'inflowShockVal');
  bindSlider('priceVolSlider', 'priceVolatilityPct', 'priceVolVal');

  document.querySelectorAll('.scenario-presets .chip-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const p = btn.dataset.preset;
      if (p === 'coldWave') {
        await applyScenario({ waterPeriod: 'dry', loadShockPct: 10, inflowShockPct: -15, priceVolatilityPct: 12 });
      } else if (p === 'wetTight') {
        await applyScenario({
          waterPeriod: 'wet',
          loadShockPct: 8,
          inflowShockPct: -18,
          priceVolatilityPct: 10,
          wetSupplyDemandRatio: 0.99,
        });
      } else {
        await applyScenario({
          waterPeriod: 'dry',
          loadShockPct: 0,
          inflowShockPct: 0,
          priceVolatilityPct: 0,
          wetSupplyDemandRatio: 1.12,
        });
      }
    });
  });
}

async function applyScenario(patch) {
  try {
    appState = await api('/api/scenario', 'POST', patch);
    renderAll(appState);
    showToast(`情景已更新：${appState.waterRule.name}，96点预测与影子日清已重算`);
  } catch (err) {
    showToast(err.message, true);
  }
}

function syncScenarioInputs(sc) {
  document.querySelectorAll('#waterBtns .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.water === sc.waterPeriod);
  });
  const setS = (id, labelId, val) => {
    document.getElementById(id).value = val;
    document.getElementById(labelId).textContent = `${val >= 0 ? '+' : ''}${val}%`;
  };
  setS('loadShockSlider', 'loadShockVal', sc.loadShockPct);
  setS('inflowShockSlider', 'inflowShockVal', sc.inflowShockPct);
  setS('priceVolSlider', 'priceVolVal', sc.priceVolatilityPct);
}

function renderAll(state) {
  syncScenarioInputs(state.scenario);
  renderOverview(state);
  renderForecastTab(state);
  renderShadowTab(state);
  renderRedlineTab(state);
  if (state.p2) {
    renderRetailTab(state);
    renderPortfolioTab(state);
  }
  if (state.p3) {
    renderVppEssTab(state);
    renderGreenSynergyTab(state);
  }
  requestAnimationFrame(() => renderCharts(state));
}

function renderOverview(state) {
  const k = state.kpis;
  const c = state.compliance;
  const badge = document.getElementById('navPropBadge');
  badge.textContent = k.pendingProposals;
  badge.classList.toggle('zero', k.pendingProposals === 0);

  const covClass = k.coveragePct < 80 ? 'danger' : k.coveragePct < 82 ? 'warn' : 'ok';
  const riskBadgeClass = k.riskLevel === 'HIGH' ? 'red' : k.riskLevel === 'MEDIUM' ? 'amber' : 'green';

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card ${covClass}">
      <div class="kpi-title">
        <span>当月签约覆盖率</span>
        <span class="status-badge ${k.coveragePct < 80 ? 'red' : 'green'}">下限 80%</span>
      </div>
      <div class="kpi-val">${k.coveragePct.toFixed(2)}%</div>
      <div class="kpi-sub">${
        k.shortageMwh > 0
          ? `缺口 ${fmtNum(k.shortageMwh)} MWh｜预计罚金 ${fmtYuan(k.estimatedPenaltyYuan)}`
          : '已达标｜无 60% 考核罚金风险'
      }</div>
    </div>
    <div class="kpi-card ${k.dailyNetMarginAfterReserveYuan < 100000 ? 'warn' : 'ok'}">
      <div class="kpi-title">
        <span>今日影子日清净毛利</span>
        <span class="status-badge blue">日清月结</span>
      </div>
      <div class="kpi-val">${fmtYuan(k.dailyNetMarginAfterReserveYuan)}</div>
      <div class="kpi-sub">度电净毛利 ${k.unitNetMarginYuanPerMwh.toFixed(2)} 元/MWh（已扣考核准备金）</div>
    </div>
    <div class="kpi-card ok">
      <div class="kpi-title">
        <span>96点负荷预测 MAPE</span>
        <span class="status-badge green">P90命中 ${k.p90CoveragePct}%</span>
      </div>
      <div class="kpi-val">${k.loadMapePct.toFixed(2)}%</div>
      <div class="kpi-sub">现货电价 MAE ±${k.priceMaeYuan.toFixed(1)} 元/MWh（截至 ${state.meta.currentSlot}）</div>
    </div>
    <div class="kpi-card ${k.riskLevel === 'HIGH' ? 'danger' : k.riskLevel === 'MEDIUM' ? 'warn' : 'ok'}">
      <div class="kpi-title">
        <span>四川三级风险防控</span>
        <span class="status-badge ${riskBadgeClass}">${k.riskLevel}</span>
      </div>
      <div class="kpi-val" style="font-size:18px;line-height:1.35;">${k.riskLabel}</div>
      <div class="kpi-sub">市场力缓解：${state.mitigationActive ? '已激活' : '未触发'}</div>
    </div>
    <div class="kpi-card ${k.sameControllerSharePct > 18 ? 'warn' : 'ok'}">
      <div class="kpi-title">
        <span>同实控人签约占比</span>
        <span class="status-badge blue">上限 20%</span>
      </div>
      <div class="kpi-val">${k.sameControllerSharePct.toFixed(2)}%</div>
      <div class="kpi-sub">距离 20% 监管红线余量 ${(20 - k.sameControllerSharePct).toFixed(2)}%</div>
    </div>
    <div class="kpi-card ${k.pendingProposals > 0 ? 'warn' : 'ok'}">
      <div class="kpi-title">
        <span>待人工签批策略草案</span>
        <span class="status-badge ${k.pendingProposals > 0 ? 'amber' : 'green'}">人在回路</span>
      </div>
      <div class="kpi-val">${k.pendingProposals} 条</div>
      <div class="kpi-sub">确定性求解生成草案，严禁自动下单</div>
    </div>
  `;

  document.getElementById('syncTimeTag').textContent = `SoR 最近镜像同步：${state.sorSnapshot.syncedAt}`;
  document.getElementById('archPropStat').textContent = `当前待签批 ${k.pendingProposals} 条 · 签批后受控回写`;
  document.getElementById('archDataStat').textContent = `${state.waterRule.name} · 6大客户群96点曲线`;
  document.getElementById('archCalcStat').textContent = `负荷MAPE ${k.loadMapePct}% · 今日净毛利 ${fmtYuan(k.dailyNetMarginAfterReserveYuan)}`;
  document.getElementById('archGuardStat').textContent = `签约 ${k.coveragePct}%｜同控 ${k.sameControllerSharePct}%`;
  document.getElementById('archSorContractStat').textContent = `已签 ${fmtNum(c.totalContractMwh)} MWh（均价 ¥${state.sorSnapshot.weightedContractPrice}）`;
  document.getElementById('archSorFinanceStat').textContent = `正式关账至 ${state.sorSnapshot.groupFinanceLedger.lastClosedMonth}（滞后30天）`;
  document.getElementById('archSorShareStat').textContent = `华能系合计 ${fmtNum(c.sameControllerTotalMwh)} MWh（${k.sameControllerSharePct}%）`;

  document.getElementById('contractSummaryTag').textContent =
    `已签 ${fmtNum(state.sorSnapshot.totalContractMwh)} MWh / 预测全月 ${fmtNum(c.forecastMonthlyMwh)} MWh（加权均价 ¥${state.sorSnapshot.weightedContractPrice}/MWh）`;

  document.getElementById('contractsTableBody').innerHTML = state.sorSnapshot.contracts
    .map(
      (ct) => `
      <tr>
        <td><strong>${ct.contractId}</strong></td>
        <td>${ct.type}</td>
        <td>${fmtNum(ct.volumeMwh)}</td>
        <td>¥${ct.priceYuanPerMwh.toFixed(2)}</td>
        <td>${ct.channel}</td>
        <td>${ct.signedAt}</td>
      </tr>
    `
    )
    .join('');

  document.getElementById('traceList').innerHTML = state.traces
    .map(
      (t) => `
      <div class="trace-item ${t.level}">
        <div class="trace-meta"><span>${t.id}</span><span>${t.time}</span></div>
        <div class="trace-route">${t.from} → ${t.to}</div>
        <div>${t.event}</div>
      </div>
    `
    )
    .join('');
}

function renderForecastTab(state) {
  const k = state.kpis;
  const b = state.shadowBillAudit;
  document.getElementById('forecastStrip').innerHTML = `
    <div class="strip-item"><span>当前水期与中长期限价</span><strong>${state.waterRule.name.split('（')[0]} · ≤¥${state.waterRule.midLongCap}</strong></div>
    <div class="strip-item"><span>今日预测总电量 / 日均合约</span><strong>${fmtNum(b.dailyLoadMwh, 1)} / ${fmtNum(b.dailyContractMwh, 1)} MWh</strong></div>
    <div class="strip-item"><span>96点负荷 MAPE / P90命中率</span><strong>${k.loadMapePct}% / ${k.p90CoveragePct}%</strong></div>
    <div class="strip-item"><span>今日现货均价 / 零售24h均价</span><strong>¥${b.avgSpotPrice} / ¥${b.avgRetailPrice}</strong></div>
  `;

  document.getElementById('priceChartMeta').textContent = `${state.waterRule.name}限价 ¥${state.waterRule.midLongCap}｜现货 0–800 元/MWh`;

  document.getElementById('customersTableBody').innerHTML = state.customers
    .map(
      (cu) => `
      <tr>
        <td>
          <strong>${cu.name}</strong>
          <div>
            <span class="meta-tag">${cu.industry}</span>
            ${cu.highEnergy ? '<span class="status-badge amber">高耗能·无上限</span>' : ''}
          </div>
        </td>
        <td>${cu.bus220kv}</td>
        <td>${cu.packageType}<br/><small style="color:var(--text-dim)">浮动价 +${cu.floatSpread.toFixed(1)} 元/MWh</small></td>
        <td>${fmtNum(cu.dailyForecastMwh, 1)}</td>
        <td>${fmtNum(cu.dailyContractMwh, 1)}</td>
        <td class="${cu.dailyDeviationMwh > 0 ? 'num-neg' : 'num-pos'}">
          ${cu.dailyDeviationMwh >= 0 ? '+' : ''}${fmtNum(cu.dailyDeviationMwh, 1)} (${cu.deviationPct >= 0 ? '+' : ''}${cu.deviationPct}%)
        </td>
        <td class="${cu.dailyMarginYuan >= 0 ? 'num-pos' : 'num-neg'}">
          ${fmtYuan(cu.dailyMarginYuan)}<br/><small style="color:var(--text-dim)">${cu.unitMarginYuanPerMwh.toFixed(2)} 元/MWh</small>
        </td>
      </tr>
    `
    )
    .join('');
}

function renderShadowTab(state) {
  const fl = state.sorSnapshot.groupFinanceLedger;
  const b = state.shadowBillAudit;
  document.getElementById('sorClosedTitle').textContent =
    `最近已关账月：${fl.lastClosedMonth}（月结毛利 ${fmtYuan(fl.closedGrossMarginYuan)}）`;
  document.getElementById('sorClosedDetail').textContent =
    `收入 ${fmtYuan(fl.closedRevenueYuan)}｜购电成本 ${fmtYuan(fl.closedPowerCostYuan)}。集团财务按月关账，无法在月内连续开市窗口实时止损。`;

  document.getElementById('shadowHeadline').textContent =
    `今日（${b.settleDate}）扣准备金净毛利：${fmtYuan(b.dailyNetMarginAfterReserveYuan)}（${b.unitNetMarginYuanPerMwh.toFixed(2)} 元/MWh）`;
  document.getElementById('shadowSubline').textContent =
    `毛利 ${fmtYuan(b.dailyGrossMarginYuan)}｜日均80%考核准备金 ${fmtYuan(b.dailyPenaltyReserveYuan)}｜今日现货净偏差 ${b.dailyDeviationMwh >= 0 ? '+' : ''}${fmtNum(b.dailyDeviationMwh, 1)} MWh`;

  document.getElementById('auditStepsBox').innerHTML = b.auditSteps
    .map(
      (st) => `
      <div class="audit-row">
        <div class="audit-row-top">
          <span>${st.label}</span>
          <span class="${st.result.startsWith('-') ? 'num-neg' : 'num-pos'}">${st.result}</span>
        </div>
        <div class="audit-formula">${st.formula}</div>
      </div>
    `
    )
    .join('');

  document.getElementById('sensitivityBox').textContent = `敏感性测算：${b.sensitivityNote}`;

  document.getElementById('history7dBody').innerHTML = state.dailyHistory7d
    .map(
      (d) => `
      <tr style="${d.isToday ? 'background:rgba(34,211,238,0.1)' : ''}">
        <td><strong>${d.date}${d.isToday ? '（今日）' : ''}</strong></td>
        <td>${fmtNum(d.loadMwh, 1)}</td>
        <td>${fmtNum(d.contractMwh, 1)}</td>
        <td class="${d.deviationMwh > 0 ? 'num-neg' : 'num-pos'}">${d.deviationMwh >= 0 ? '+' : ''}${fmtNum(d.deviationMwh, 1)}</td>
        <td>${fmtYuan(d.retailRevenueYuan)}</td>
        <td>${fmtYuan(d.totalCostYuan)}</td>
        <td class="${d.penaltyReserveYuan > 0 ? 'num-neg' : ''}">${fmtYuan(d.penaltyReserveYuan)}</td>
        <td class="${d.netMarginYuan >= 0 ? 'num-pos' : 'num-neg'}">${fmtYuan(d.netMarginYuan)} (${d.unitMarginYuanPerMwh})</td>
      </tr>
    `
    )
    .join('');

  document.getElementById('preAuditList').innerHTML = fl.preAuditBatches
    .map(
      (batch) => `
      <div class="pre-audit-item">
        <div class="trace-meta"><strong>${batch.batchNo}</strong><span>${batch.createdAt}</span></div>
        <div>结算日：${batch.settleDate}｜核验净毛利：<strong>${fmtYuan(batch.netMarginYuan)}</strong></div>
        <div style="color:var(--text-dim);margin-top:3px;">${batch.status}</div>
      </div>
    `
    )
    .join('');
}

function renderRedlineTab(state) {
  const c = state.compliance;
  const k = state.kpis;

  const covColor = k.coveragePct < 80 ? 'red' : k.coveragePct < 82 ? 'amber' : 'green';
  const shareColor = k.sameControllerSharePct > 20 ? 'red' : k.sameControllerSharePct > 18 ? 'amber' : 'green';
  const riskColor = k.riskLevel === 'HIGH' ? 'red' : k.riskLevel === 'MEDIUM' ? 'amber' : 'green';

  document.getElementById('guardrailGrid').innerHTML = `
    <div class="guard-card ${covColor}">
      <div class="kpi-title">
        <strong>红线 1：月度签约电量 ≥ 80%</strong>
        <span class="status-badge ${covColor}">${k.coveragePct.toFixed(2)}%</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${Math.min(100, k.coveragePct)}%;background:${
          covColor === 'red' ? '#f43f5e' : covColor === 'amber' ? '#f59e0b' : '#22c55e'
        };"></div>
        <div class="progress-marker" style="left:80%;" title="80% 监管红线"></div>
      </div>
      <div class="kpi-sub">已签 ${fmtNum(c.totalContractMwh)} / 80%门槛 ${fmtNum(c.minRequiredContractMwh)} MWh</div>
      <div class="kpi-sub" style="margin-top:4px;color:${c.shortageMwh > 0 ? '#fda4af' : '#86efac'}">${c.penaltyFormula}</div>
    </div>

    <div class="guard-card ${shareColor}">
      <div class="kpi-title">
        <strong>红线 2：同实控人占比 ≤ 20%</strong>
        <span class="status-badge ${shareColor}">${k.sameControllerSharePct.toFixed(2)}%</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${Math.min(100, (k.sameControllerSharePct / 25) * 100)}%;background:#38bdf8;"></div>
        <div class="progress-marker" style="left:80%;" title="20% 监管上限"></div>
      </div>
      <div class="kpi-sub">华能系在川合计 ${fmtNum(c.sameControllerTotalMwh)} MWh / 全省月均 ${fmtNum(c.monthlyMarketMwh)} MWh</div>
      <div class="kpi-sub" style="margin-top:4px;">可继续安全补签空间充足</div>
    </div>

    <div class="guard-card ${riskColor}">
      <div class="kpi-title">
        <strong>红线 3：四川三级风险防控 &amp; 市场力缓解</strong>
        <span class="status-badge ${riskColor}">${k.riskLabel}</span>
      </div>
      <div class="kpi-sub" style="margin-top:8px;">${c.riskReasons.join('；')}</div>
      <div class="kpi-sub" style="margin-top:6px;color:#bae6fd;">市场力缓解：<strong>${
        c.mitigationActive ? '已激活' : '未触发'
      }</strong>（${c.mitigationNote}）</div>
    </div>
  `;

  const listEl = document.getElementById('proposalsList');
  if (!state.proposals.length) {
    listEl.innerHTML = `<div class="proposal-card">当前无补签策略草案，可点击右上角“按当前情景重算补签草案”手动演练。</div>`;
  } else {
    listEl.innerHTML = state.proposals
      .map((p) => {
        const isPending = p.status === 'PENDING_HUMAN_APPROVAL';
        const badgeHtml = isPending
          ? '<span class="status-badge amber">待人工签批</span>'
          : p.status === 'APPROVED_AND_EXECUTED'
            ? `<span class="status-badge green">已签批写入 · ${p.sorContractId}</span>`
            : '<span class="status-badge red">已人工驳回</span>';
        return `
          <div class="proposal-card ${isPending ? 'pending' : p.status === 'APPROVED_AND_EXECUTED' ? 'approved' : ''}">
            <div class="proposal-head">
              <div>
                <strong>${p.id}</strong> · <span class="meta-tag">${p.waterPeriodName}</span>
                <small style="color:var(--text-dim);margin-left:6px;">${p.trigger}（${p.createdAt}）</small>
              </div>
              ${badgeHtml}
            </div>
            <ul class="rationale-list">
              ${p.rationale.map((r) => `<li>${r}</li>`).join('')}
            </ul>
            ${
              isPending
                ? `
              <form class="review-form" data-proposal-id="${p.id}">
                <label>
                  <span>补签电量（MWh）</span>
                  <input type="number" name="volumeMwh" value="${p.recommendedMwh}" min="500" step="500" required />
                </label>
                <label>
                  <span>最高挂牌限价（≤¥${p.seasonalCap}）</span>
                  <input type="number" name="limitPrice" value="${p.suggestedLimitPrice}" step="0.1" required />
                </label>
                <label>
                  <span>合规签批人</span>
                  <input type="text" name="operator" value="首席交易员 · 陈工" required />
                </label>
                <label>
                  <span>签批/风控意见</span>
                  <input type="text" name="comment" value="已核对80%红线与限价区间，同意月内补签" />
                </label>
                <div class="review-actions">
                  <span style="font-size:11px;color:#fde68a;">预计规避考核罚金 ${fmtYuan(p.avoidedPenaltyYuan)}｜补签后预计签约率 ${p.projectedCoveragePct}%</span>
                  <div style="display:flex;gap:8px;">
                    <button type="button" class="btn-danger" data-review-action="REJECT">驳回并留痕</button>
                    <button type="submit" class="btn-primary">人工签批并受控写回交易台账</button>
                  </div>
                </div>
              </form>
            `
                : `
              <div style="font-size:12px;color:var(--text-dim);border-top:1px dashed rgba(86,173,219,0.2);padding-top:8px;">
                审批结论：<strong>${p.decisionLog.action}</strong>｜审批人：${p.decisionLog.operator}｜时间：${p.decisionLog.decidedAt}<br/>
                审批意见：${p.decisionLog.comment}
              </div>
            `
            }
          </div>
        `;
      })
      .join('');
  }
}

function setupActions() {
  document.getElementById('runShadowBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/shadow-settle/run', 'POST', { operator: '结算合规岗 · 周工' });
      appState = res.state;
      renderAll(appState);
      showToast(`已生成预审批次 ${res.batch.batchNo}，提前锁定今日日清偏差`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('genProposalBtn').addEventListener('click', async () => {
    try {
      const res = await api('/api/proposals/generate', 'POST', {});
      appState = res.state;
      renderAll(appState);
      showToast(`确定性求解器已生成新草案 ${res.proposal.id}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('proposalsList').addEventListener('submit', async (e) => {
    const form = e.target.closest('.review-form');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    try {
      const res = await api('/api/proposals/review', 'POST', {
        proposalId: form.dataset.proposalId,
        action: 'APPROVE',
        volumeMwh: Number(fd.get('volumeMwh')),
        limitPrice: Number(fd.get('limitPrice')),
        operator: fd.get('operator'),
        comment: fd.get('comment'),
      });
      appState = res.state;
      renderAll(appState);
      showToast(`签批成功！已受控写回交易台账 ${res.sorOrder.contractId}，签约率更新为 ${appState.kpis.coveragePct}%`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('proposalsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-review-action="REJECT"]');
    if (!btn) return;
    const form = btn.closest('.review-form');
    const fd = new FormData(form);
    try {
      const res = await api('/api/proposals/review', 'POST', {
        proposalId: form.dataset.proposalId,
        action: 'REJECT',
        operator: fd.get('operator'),
        comment: fd.get('comment') || '暂缓执行',
      });
      appState = res.state;
      renderAll(appState);
      showToast(`已驳回草案 ${form.dataset.proposalId} 并记入审计流`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const askAssistant = async (question) => {
    try {
      const ans = await api('/api/assistant/query', 'POST', { question });
      document.getElementById('assistantOutput').innerHTML = `
        <h4>${ans.title}</h4>
        <div>${ans.summary}</div>
        <ul>${ans.bullets.map((b) => `<li>${b}</li>`).join('')}</ul>
      `;
    } catch (err) {
      showToast(err.message, true);
    }
  };

  document.getElementById('quickAsks').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    document.getElementById('assistantInput').value = btn.dataset.q;
    askAssistant(btn.dataset.q);
  });

  document.getElementById('assistantForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = document.getElementById('assistantInput').value;
    askAssistant(q);
  });

  // 默认加载一次红线复算说明
  askAssistant('复算当前80%签约红线和考核罚金');
}

// ==================== 自定义高清交互图表（96点负荷 / 96点电价 / 24h净毛利） ====================

function prepCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10) return null;
  const dpr = window.devicePixelRatio || 1;
  const w = rect.width;
  const h = Number(canvas.getAttribute('height')) || 280;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  return { ctx, w, h };
}

function drawGrid(ctx, pad, w, h, yMin, yMax, steps, unit) {
  ctx.strokeStyle = 'rgba(148, 197, 233, 0.13)';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#8fb3d4';
  ctx.font = '11px sans-serif';
  const plotH = h - pad.top - pad.bottom;

  for (let i = 0; i <= steps; i++) {
    const y = pad.top + (plotH * i) / steps;
    const val = yMax - ((yMax - yMin) * i) / steps;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.round(val)}`, pad.left - 6, y + 4);
  }
  ctx.textAlign = 'left';
  ctx.fillText(unit, pad.left, pad.top - 8);
}

function renderCharts(state) {
  drawLoadChart(state);
  drawPriceChart(state);
  drawHourlyMarginChart(state);
  if (state.p2) {
    drawRetailScenarioChart(state);
    drawFrontierChart(state);
  }
  if (state.p3) {
    drawVppBusChart(state);
    drawStorageChart(state);
    drawGreenDirectChart(state);
  }
}

// ==================== P2：零售套餐智能精算 Agent 渲染与图表 ====================

function fillRetailForm(cfg) {
  document.getElementById('rtCustomerName').value = cfg.customerName;
  document.getElementById('rtProfile').value = cfg.profile;
  document.getElementById('rtAnnualMwh').value = cfg.annualMwh;
  document.getElementById('rtFloatSpread').value = cfg.floatSpread;
  document.getElementById('rtLinkedRatio').value = cfg.linkedRatioPct;
  document.getElementById('rtCreditGrade').value = cfg.creditGrade;
  document.getElementById('rtIndustry').value = cfg.industry;
  document.getElementById('rtHighEnergy').checked = Boolean(cfg.highEnergy);
}

function readRetailForm() {
  return {
    customerName: document.getElementById('rtCustomerName').value,
    profile: document.getElementById('rtProfile').value,
    annualMwh: Number(document.getElementById('rtAnnualMwh').value),
    floatSpread: Number(document.getElementById('rtFloatSpread').value),
    linkedRatioPct: Number(document.getElementById('rtLinkedRatio').value),
    creditGrade: document.getElementById('rtCreditGrade').value,
    industry: document.getElementById('rtIndustry').value,
    highEnergy: document.getElementById('rtHighEnergy').checked,
  };
}

function renderRetailTab(state) {
  const { retailProfiles, retailSimulation: sim, retailQuotes } = state.p2;
  fillRetailForm(sim.input);

  const riskBadgeCls = sim.riskLevel === 'HIGH' ? 'red' : sim.riskLevel === 'MEDIUM' ? 'amber' : 'green';
  document.getElementById('retailRiskTag').textContent =
    `风控等级：${sim.riskLevel === 'HIGH' ? '高风险拦截' : sim.riskLevel === 'MEDIUM' ? '中风险提示' : '低风险绿灯'}`;

  document.getElementById('retailKpiStrip').innerHTML = `
    <div class="strip-item">
      <span>年化加权预期度电毛利</span>
      <strong class="${sim.expectedUnitMargin >= 4 ? 'num-pos' : sim.expectedUnitMargin < 2 ? 'num-neg' : ''}">${sim.expectedUnitMargin.toFixed(2)} 元/MWh</strong>
    </div>
    <div class="strip-item">
      <span>预期年化总毛利贡献</span>
      <strong class="${sim.annualExpectedMarginWan >= 0 ? 'num-pos' : 'num-neg'}">${fmtNum(sim.annualExpectedMarginWan, 1)} 万元</strong>
    </div>
    <div class="strip-item">
      <span>盈亏平衡最低浮动价</span>
      <strong>${sim.breakEvenSpread.toFixed(2)} 元/MWh</strong>
    </div>
    <div class="strip-item">
      <span>AI 推荐安全报价区间（限价2–20）</span>
      <strong style="color:var(--cyan);">+${sim.recommendedRange[0]} ～ +${sim.recommendedRange[1]} 元/MWh</strong>
    </div>
  `;

  document.getElementById('retailProfilesGrid').innerHTML = retailProfiles
    .map(
      (p) => `
      <div class="profile-card ${sim.input.customerName === p.name ? 'selected' : ''}" data-profile-id="${p.id}">
        <strong title="${p.name}">${p.name}</strong>
        <div style="color:var(--cyan);margin-bottom:2px;">${p.clusterName.split('（')[0]}</div>
        <div style="color:var(--text-dim);">峰谷比 ${p.peakValleyRatio}｜晚峰 ${p.eveningSharePct}%</div>
        <div style="margin-top:4px;display:flex;justify-content:space-between;align-items:center;">
          <span>现价 +${p.floatSpread}</span>
          <span class="status-badge ${p.curveRiskPremium >= 4 ? 'amber' : 'green'}">${p.tag}</span>
        </div>
      </div>
    `
    )
    .join('');

  document.getElementById('retailFormulaAudit').textContent = `确定性复算：${sim.formulaAudit}`;

  document.getElementById('retailRuleChecks').innerHTML = sim.ruleChecks
    .map(
      (r) => `
      <div class="rule-check-item ${r.status}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:2px;">
          <strong>${r.code} · ${r.title}</strong>
          <span class="status-badge ${r.status === 'BLOCK' ? 'red' : r.status === 'WARN' ? 'amber' : 'green'}">${r.status}</span>
        </div>
        <div style="color:var(--text-dim);">${r.detail}</div>
      </div>
    `
    )
    .join('');

  document.getElementById('retailQuotesBody').innerHTML = retailQuotes
    .map(
      (q) => `
      <tr>
        <td><strong>${q.quoteNo}</strong></td>
        <td>
          <strong>${q.customerName}</strong>
          <div><span class="meta-tag">${q.industry}</span> ${q.highEnergy ? '<span class="status-badge amber">高耗能·无上限</span>' : ''}</div>
        </td>
        <td>${fmtNum(q.annualMwh)}</td>
        <td>联动 ${q.linkedRatioPct}%<br/><small style="color:var(--cyan);">浮动 +${q.floatSpread} 元/MWh</small></td>
        <td class="${q.expectedUnitMargin >= 0 ? 'num-pos' : 'num-neg'}">${q.expectedUnitMargin} 元/MWh<br/><small style="color:var(--text-dim);">${fmtNum(q.annualExpectedMarginWan, 1)} 万元/年</small></td>
        <td><span class="status-badge ${q.riskLevel === 'HIGH' ? 'red' : q.riskLevel === 'MEDIUM' ? 'amber' : 'green'}">${q.riskLevel}</span></td>
        <td>${q.operator}<br/><small style="color:var(--text-dim);">${q.status}（${q.signedAt}）</small></td>
      </tr>
    `
    )
    .join('');

  // 保存风险标识便于交互参考
  document.getElementById('retailApproveForm').dataset.riskBadge = riskBadgeCls;
}

function drawRetailScenarioChart(state) {
  const canvas = document.getElementById('retailScenarioChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 24, right: 20, bottom: 32, left: 48 };
  const items = state.p2.retailSimulation.scenarioResults;

  const vals = items.flatMap((x) => [x.unitMarginYuanPerMwh, x.curveAndBasisCost, 0]);
  const yMax = Math.ceil((Math.max(12, ...vals) * 1.15) / 5) * 5;
  const yMin = Math.floor((Math.min(-6, ...vals) * 1.2) / 5) * 5;

  drawGrid(ctx, pad, w, h, yMin, yMax, 4, '元/MWh');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;
  const zeroY = yOf(0);

  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(pad.left, zeroY);
  ctx.lineTo(w - pad.right, zeroY);
  ctx.stroke();

  const step = plotW / items.length;
  const barW = Math.min(54, step * 0.45);

  items.forEach((it, i) => {
    const cx = pad.left + step * (i + 0.5);
    const yVal = yOf(it.unitMarginYuanPerMwh);
    ctx.fillStyle = it.unitMarginYuanPerMwh >= 0 ? 'rgba(34, 197, 94, 0.78)' : 'rgba(244, 63, 94, 0.82)';
    ctx.fillRect(cx - barW / 2, Math.min(yVal, zeroY), barW, Math.max(3, Math.abs(yVal - zeroY)));

    ctx.fillStyle = '#e6f2ff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(
      `${it.unitMarginYuanPerMwh >= 0 ? '+' : ''}${it.unitMarginYuanPerMwh}`,
      cx,
      it.unitMarginYuanPerMwh >= 0 ? yVal - 6 : yVal + 13
    );

    ctx.fillStyle = '#8fb3d4';
    ctx.font = '11px sans-serif';
    ctx.fillText(it.name.split('（')[0], cx, h - 10);
  });

  // 叠加风险成本折线
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  items.forEach((it, i) => {
    const cx = pad.left + step * (i + 0.5);
    if (i === 0) ctx.moveTo(cx, yOf(it.curveAndBasisCost));
    else ctx.lineTo(cx, yOf(it.curveAndBasisCost));
  });
  ctx.stroke();

  attachChartHover(canvas, 'retailTooltip', items, pad, plotW, (it) => `
    <strong>${it.name}（权重 ${it.weightPct}%）</strong><br/>
    情景度电毛利：<strong>${it.unitMarginYuanPerMwh >= 0 ? '+' : ''}${it.unitMarginYuanPerMwh} 元/MWh</strong><br/>
    曲线与现货风险成本：${it.curveAndBasisCost} 元/MWh<br/>
    分期毛利贡献：${it.marginWan} 万元
  `);
}

// ==================== P2：月度/月内仓位运筹助手渲染与有效前沿图 ====================

function renderPortfolioTab(state) {
  const pf = state.p2.portfolio;
  document.getElementById('pfWaterTag').textContent = `${pf.waterPeriodName}｜限价上限 ¥${pf.seasonalCap}/MWh`;

  document.querySelectorAll('#riskProfileBtns .seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.risk === pf.riskProfile);
  });

  const slider = document.getElementById('pfTargetCovSlider');
  slider.value = pf.recommended.coveragePct;
  document.getElementById('pfTargetCovVal').textContent =
    pf.customTargetCoveragePct !== null
      ? `${pf.recommended.coveragePct}%（手动）`
      : `${pf.recommended.coveragePct}%（AI最优点）`;

  document.getElementById('pfCompareStrip').innerHTML = `
    <div class="strip-item">
      <span>签约覆盖率（当前 → 目标）</span>
      <strong>${pf.current.coveragePct}% → <span style="color:var(--cyan);">${pf.recommended.coveragePct}%</span></strong>
    </div>
    <div class="strip-item">
      <span>预期月度净毛利增厚</span>
      <strong class="${pf.recommended.marginUpliftWan >= 0 ? 'num-pos' : 'num-neg'}">${pf.recommended.marginUpliftWan >= 0 ? '+' : ''}${pf.recommended.marginUpliftWan} 万元/月</strong>
    </div>
    <div class="strip-item">
      <span>极端情景 CVaR95 风险压降</span>
      <strong class="num-pos">-${Math.max(0, pf.recommended.cvarReductionWan)} 万元</strong>
    </div>
    <div class="strip-item">
      <span>执行后同实控人份额（≤20%）</span>
      <strong>${pf.recommended.projectedSameControllerSharePct}%（安全）</strong>
    </div>
  `;

  document.getElementById('pfExplanation').textContent = `运筹求解结论：${pf.explanation}`;

  const legsHtml = pf.legs
    .map(
      (leg, idx) => `
      <div class="pf-leg-card" data-leg-idx="${idx}" data-channel-name="${leg.channelName}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong>${idx + 1}. ${leg.channelName}</strong>
          <span class="meta-tag">${leg.channelCode}</span>
        </div>
        <div style="font-size:11px;color:var(--text-dim);margin-top:3px;">${leg.rationale}</div>
        <div class="pf-leg-inputs">
          <label>
            <span>拟增持电量（MWh）</span>
            <input type="number" class="pf-leg-vol" value="${leg.volumeMwh}" min="0" step="500" />
          </label>
          <label>
            <span>最高限价（≤¥${pf.seasonalCap}）</span>
            <input type="number" class="pf-leg-price" value="${leg.limitPrice}" step="0.1" />
          </label>
        </div>
      </div>
    `
    )
    .join('');

  document.getElementById('pfLegsContainer').innerHTML = legsHtml;

  const execBtn = document.getElementById('pfExecuteBtn');
  const guardHint = document.getElementById('pfGuardHint');
  if (pf.recommended.neededAddMwh <= 0) {
    guardHint.textContent = '当前仓位已达目标，如需加仓可手动调整各通道电量';
    guardHint.style.color = '#bae6fd';
  } else {
    guardHint.textContent = `合计拟补仓 +${fmtNum(pf.recommended.neededAddMwh)} MWh｜严守水期限价与20%同控护栏`;
    guardHint.style.color = '#86efac';
  }
  execBtn.disabled = false;
}

function drawFrontierChart(state) {
  const canvas = document.getElementById('frontierChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 26, right: 54, bottom: 28, left: 56 };
  const pf = state.p2.portfolio;
  const pts = pf.frontierPoints;

  const margins = pts.map((p) => p.expectedMonthlyMarginWan);
  const yMin = Math.floor((Math.min(...margins) * 0.9) / 50) * 50;
  const yMax = Math.ceil((Math.max(...margins) * 1.1) / 50) * 50;

  drawGrid(ctx, pad, w, h, yMin, yMax, 4, '净毛利(万)');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const minCov = pts[0].coveragePct;
  const maxCov = pts[pts.length - 1].coveragePct;
  const xOfCov = (cov) => pad.left + ((clamp(cov, minCov, maxCov) - minCov) / (maxCov - minCov)) * plotW;
  const yOfM = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;

  const cvars = pts.map((p) => p.cvar95LossWan);
  const cMax = Math.ceil((Math.max(...cvars) * 1.15) / 50) * 50;
  const yOfC = (v) => pad.top + ((cMax - v) / cMax) * plotH;

  // X轴刻度
  ctx.fillStyle = '#8fb3d4';
  ctx.textAlign = 'center';
  ctx.font = '11px sans-serif';
  pts.forEach((p, i) => {
    if (i % 2 === 0) ctx.fillText(`${p.coveragePct}%`, xOfCov(p.coveragePct), h - 8);
  });

  // 80% 考核断崖红虚线
  const x80 = xOfCov(80);
  ctx.save();
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(x80, pad.top);
  ctx.lineTo(x80, h - pad.bottom);
  ctx.stroke();
  ctx.fillStyle = '#fda4af';
  ctx.fillText('80%红线', x80 + 24, pad.top + 12);
  ctx.restore();

  // 左轴预期月净毛利曲线
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOfCov(p.coveragePct), yOfM(p.expectedMonthlyMarginWan)) : ctx.lineTo(xOfCov(p.coveragePct), yOfM(p.expectedMonthlyMarginWan))));
  ctx.stroke();

  // 右轴 CVaR95 曲线
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOfCov(p.coveragePct), yOfC(p.cvar95LossWan)) : ctx.lineTo(xOfCov(p.coveragePct), yOfC(p.cvar95LossWan))));
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.textAlign = 'left';
  ctx.fillText('CVaR(万)', w - pad.right + 4, pad.top - 8);
  ctx.fillText(`${cMax}`, w - pad.right + 4, pad.top + 6);
  ctx.fillText('0', w - pad.right + 4, h - pad.bottom);

  // 标记当前持仓点 & 目标优化点
  const drawMarker = (cov, marginWan, color, label) => {
    const mx = xOfCov(cov);
    const my = yOfM(marginWan);
    ctx.beginPath();
    ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(label, mx, my - 10);
  };

  drawMarker(pf.current.coveragePct, pf.current.expectedMonthlyMarginWan, '#f43f5e', `当前 ${pf.current.coveragePct}%`);
  drawMarker(pf.recommended.coveragePct, pf.recommended.expectedMonthlyMarginWan, '#22c55e', `目标 ${pf.recommended.coveragePct}%`);

  attachChartHover(canvas, 'frontierTooltip', pts, pad, plotW, (p) => `
    <strong>签约覆盖率 ${p.coveragePct}%</strong><br/>
    预期月度净毛利：<strong>${p.expectedMonthlyMarginWan} 万元</strong><br/>
    极端在险损失 CVaR95：${p.cvar95LossWan} 万元<br/>
    80%考核罚金：${p.penaltyWan > 0 ? `${p.penaltyWan} 万元` : '¥0（合规）'}
  `);
}

function setupP2Actions() {
  // 点击 6 家客户画像卡片一键填充并精算
  document.getElementById('retailProfilesGrid').addEventListener('click', async (e) => {
    const card = e.target.closest('.profile-card');
    if (!card || !appState?.p2) return;
    const p = appState.p2.retailProfiles.find((x) => x.id === card.dataset.profileId);
    if (!p) return;
    try {
      const res = await api('/api/p2/retail/simulate', 'POST', {
        customerId: p.id,
        customerName: p.name,
        industry: p.industry,
        profile: p.profile,
        highEnergy: p.highEnergy,
        creditGrade: p.creditGrade,
        annualMwh: p.annualMwh,
        linkedRatioPct: 80,
        floatSpread: p.floatSpread,
      });
      appState = res.state;
      renderAll(appState);
      showToast(`已载入【${p.name}】并完成 4 情景精算`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 运行零售精算
  document.getElementById('retailSimForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/p2/retail/simulate', 'POST', readRetailForm());
      appState = res.state;
      renderAll(appState);
      showToast(`精算完成：年化预期度电毛利 ${res.simulation.expectedUnitMargin} 元/MWh`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 一键采用 AI 推荐下限报价
  document.getElementById('applyRecSpreadBtn').addEventListener('click', async () => {
    if (!appState?.p2) return;
    const recMin = appState.p2.retailSimulation.recommendedRange[0];
    document.getElementById('rtFloatSpread').value = recMin;
    try {
      const res = await api('/api/p2/retail/simulate', 'POST', readRetailForm());
      appState = res.state;
      renderAll(appState);
      showToast(`已采用 AI 推荐安全浮动价 +${recMin} 元/MWh 并重算`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 人工签批零售报价单
  document.getElementById('retailApproveForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/p2/retail/approve', 'POST', {
        input: readRetailForm(),
        operator: document.getElementById('rtApprover').value,
        comment: document.getElementById('rtComment').value,
      });
      appState = res.state;
      renderAll(appState);
      showToast(`签批成功！零售报价单 ${res.quote.quoteNo} 已受控写入 SoR 营销合同库`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // P2 仓位风险偏好切换
  document.getElementById('riskProfileBtns').addEventListener('click', async (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    try {
      const res = await api('/api/p2/portfolio/optimize', 'POST', { riskProfile: btn.dataset.risk });
      appState = res.state;
      renderAll(appState);
      showToast(`已切换至【${res.portfolio.profileLabel}】，目标签约率 ${res.portfolio.recommended.coveragePct}%`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 目标签约率滑块微调
  const covSlider = document.getElementById('pfTargetCovSlider');
  covSlider.addEventListener('input', () => {
    document.getElementById('pfTargetCovVal').textContent = `${covSlider.value}%（手动）`;
  });
  covSlider.addEventListener('change', async () => {
    try {
      const res = await api('/api/p2/portfolio/optimize', 'POST', {
        customTargetCoveragePct: Number(covSlider.value),
      });
      appState = res.state;
      renderAll(appState);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 恢复 AI 最优点
  document.getElementById('pfResetOptBtn').addEventListener('click', async () => {
    if (!appState?.p2) return;
    try {
      const res = await api('/api/p2/portfolio/optimize', 'POST', {
        riskProfile: appState.p2.portfolio.riskProfile,
      });
      appState = res.state;
      renderAll(appState);
      showToast(`已恢复 AI 前沿最优签约率 ${res.portfolio.recommended.coveragePct}%`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 人工签批并执行三通道组合补仓
  document.getElementById('pfExecuteForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const legEls = Array.from(document.querySelectorAll('#pfLegsContainer .pf-leg-card'));
    const legs = legEls.map((el) => ({
      channelName: el.dataset.channelName,
      volumeMwh: Number(el.querySelector('.pf-leg-vol').value),
      limitPrice: Number(el.querySelector('.pf-leg-price').value),
    }));
    try {
      const res = await api('/api/p2/portfolio/execute', 'POST', {
        legs,
        operator: document.getElementById('pfOperator').value,
        comment: document.getElementById('pfComment').value,
      });
      appState = res.state;
      renderAll(appState);
      showToast(
        `组合补仓签批成功！已写入 ${res.orders.length} 笔 SoR 合约，当前签约率升至 ${appState.kpis.coveragePct}%`
      );
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

function drawLoadChart(state) {
  const canvas = document.getElementById('loadChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 24, right: 16, bottom: 26, left: 48 };
  const pts = state.points96;

  const allVals = pts.flatMap((p) => [p.forecastP10Mw, p.forecastP90Mw, p.huanengGenMw, p.contractMw, p.actualLoadMw ?? p.forecastP50Mw]);
  const yMin = Math.floor((Math.min(...allVals) * 0.88) / 50) * 50;
  const yMax = Math.ceil((Math.max(...allVals) * 1.08) / 50) * 50;

  drawGrid(ctx, pad, w, h, yMin, yMax, 4, 'MW');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const xOf = (i) => pad.left + (i / 95) * plotW;
  const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;

  // X 轴刻度
  ctx.fillStyle = '#8fb3d4';
  ctx.textAlign = 'center';
  for (let i = 0; i < 96; i += 16) {
    ctx.fillText(pts[i].slot, xOf(i), h - 8);
  }
  ctx.fillText('23:45', xOf(95), h - 8);

  // 当前时刻竖线 (15:00)
  const curX = xOf(state.scenario.currentSlotIndex - 1);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(curX, pad.top);
  ctx.lineTo(curX, h - pad.bottom);
  ctx.stroke();
  ctx.restore();

  // P10-P90 概率带
  ctx.fillStyle = 'rgba(34, 211, 238, 0.18)';
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(p.forecastP90Mw)) : ctx.lineTo(xOf(i), yOf(p.forecastP90Mw))));
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(xOf(i), yOf(pts[i].forecastP10Mw));
  ctx.closePath();
  ctx.fill();

  const drawLine = (accessor, color, width = 2, dash = []) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let started = false;
    pts.forEach((p, i) => {
      const v = accessor(p);
      if (v === null || v === undefined) return;
      if (!started) {
        ctx.moveTo(xOf(i), yOf(v));
        started = true;
      } else {
        ctx.lineTo(xOf(i), yOf(v));
      }
    });
    ctx.stroke();
    ctx.restore();
  };

  drawLine((p) => p.huanengGenMw, '#22c55e', 1.6, [5, 4]);
  drawLine((p) => p.contractMw, '#f59e0b', 1.7);
  drawLine((p) => p.forecastP50Mw, '#22d3ee', 2.2);
  drawLine((p) => p.actualLoadMw, '#ffffff', 2.1);

  attachChartHover(canvas, 'loadTooltip', pts, pad, plotW, (p) => `
    <strong>时段 ${p.slot}</strong><br/>
    预测 P50：${p.forecastP50Mw} MW（${p.forecastP10Mw}–${p.forecastP90Mw}）<br/>
    实测负荷：${p.actualLoadMw !== null ? `${p.actualLoadMw} MW` : '待出清'}<br/>
    合约基准：${p.contractMw} MW<br/>
    华能参考出力：${p.huanengGenMw} MW
  `);
}

function drawPriceChart(state) {
  const canvas = document.getElementById('priceChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 24, right: 16, bottom: 26, left: 48 };
  const pts = state.points96;

  const cap = state.waterRule.midLongCap;
  const allVals = pts.flatMap((p) => [p.spotPriceP10, p.spotPriceP90, p.retailPrice, cap, p.actualSpotPrice ?? p.spotPriceP50]);
  const yMin = Math.max(0, Math.floor((Math.min(...allVals) * 0.85) / 50) * 50);
  const yMax = Math.min(820, Math.ceil((Math.max(...allVals) * 1.1) / 50) * 50);

  drawGrid(ctx, pad, w, h, yMin, yMax, 4, '元/MWh');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const xOf = (i) => pad.left + (i / 95) * plotW;
  const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;

  ctx.fillStyle = '#8fb3d4';
  ctx.textAlign = 'center';
  for (let i = 0; i < 96; i += 16) ctx.fillText(pts[i].slot, xOf(i), h - 8);
  ctx.fillText('23:45', xOf(95), h - 8);

  // 水期中长期限价红虚线
  ctx.save();
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  ctx.moveTo(pad.left, yOf(cap));
  ctx.lineTo(w - pad.right, yOf(cap));
  ctx.stroke();
  ctx.restore();

  // P10-P90 概率带
  ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(p.spotPriceP90)) : ctx.lineTo(xOf(i), yOf(p.spotPriceP90))));
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(xOf(i), yOf(pts[i].spotPriceP10));
  ctx.closePath();
  ctx.fill();

  const drawLine = (accessor, color, width = 2) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    let started = false;
    pts.forEach((p, i) => {
      const v = accessor(p);
      if (v === null || v === undefined) return;
      if (!started) {
        ctx.moveTo(xOf(i), yOf(v));
        started = true;
      } else {
        ctx.lineTo(xOf(i), yOf(v));
      }
    });
    ctx.stroke();
  };

  drawLine((p) => p.retailPrice, '#a78bfa', 1.8);
  drawLine((p) => p.spotPriceP50, '#f59e0b', 2.2);
  drawLine((p) => p.actualSpotPrice, '#ffffff', 2.0);

  attachChartHover(canvas, 'priceTooltip', pts, pad, plotW, (p) => `
    <strong>时段 ${p.slot}</strong><br/>
    现货预测 P50：¥${p.spotPriceP50}（${p.spotPriceP10}–${p.spotPriceP90}）<br/>
    实测出清价：${p.actualSpotPrice !== null ? `¥${p.actualSpotPrice}` : '待出清'}<br/>
    零售24h均价：¥${p.retailPrice}<br/>
    水期限价参考：¥${cap}
  `);
}

function drawHourlyMarginChart(state) {
  const canvas = document.getElementById('hourlyMarginChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 24, right: 44, bottom: 26, left: 56 };
  const hours = state.hourly24;

  const margins = hours.map((x) => x.netMarginYuan);
  const maxAbs = Math.max(10000, ...margins.map((m) => Math.abs(m)));
  const yMax = Math.ceil((maxAbs * 1.15) / 5000) * 5000;
  const yMin = Math.min(-5000, Math.floor((Math.min(0, ...margins) * 1.2) / 5000) * 5000);

  drawGrid(ctx, pad, w, h, yMin, yMax, 4, '毛利(元)');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;
  const zeroY = yOf(0);

  // 0 基准线
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(pad.left, zeroY);
  ctx.lineTo(w - pad.right, zeroY);
  ctx.stroke();

  const barStep = plotW / 24;
  const barW = Math.max(6, barStep * 0.62);

  hours.forEach((hr, i) => {
    const cx = pad.left + barStep * (i + 0.5);
    const yVal = yOf(hr.netMarginYuan);
    ctx.fillStyle = hr.netMarginYuan >= 0 ? 'rgba(34, 197, 94, 0.75)' : 'rgba(244, 63, 94, 0.8)';
    ctx.fillRect(cx - barW / 2, Math.min(yVal, zeroY), barW, Math.max(2, Math.abs(yVal - zeroY)));
    if (i % 3 === 0) {
      ctx.fillStyle = '#8fb3d4';
      ctx.textAlign = 'center';
      ctx.font = '11px sans-serif';
      ctx.fillText(`${String(hr.hour).padStart(2, '0')}h`, cx, h - 8);
    }
  });

  // 右轴现货均价折线
  const pMax = Math.max(500, ...hours.map((x) => x.avgSpotPrice)) * 1.1;
  const pyOf = (p) => pad.top + ((pMax - p) / pMax) * plotH;
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  hours.forEach((hr, i) => {
    const cx = pad.left + barStep * (i + 0.5);
    if (i === 0) ctx.moveTo(cx, pyOf(hr.avgSpotPrice));
    else ctx.lineTo(cx, pyOf(hr.avgSpotPrice));
  });
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.textAlign = 'left';
  ctx.fillText('电价', w - pad.right + 4, pad.top - 8);
  ctx.fillText(`${Math.round(pMax)}`, w - pad.right + 4, pad.top + 6);
  ctx.fillText('0', w - pad.right + 4, h - pad.bottom);

  attachChartHover(canvas, 'hourlyTooltip', hours, pad, plotW, (hr) => `
    <strong>${hr.label} 时段</strong><br/>
    用电量：${hr.loadMwh} MWh｜偏差 ${hr.deviationMwh >= 0 ? '+' : ''}${hr.deviationMwh} MWh<br/>
    现货均价：¥${hr.avgSpotPrice}｜零售价 ¥${hr.retailPriceYuanPerMwh}<br/>
    时段毛利：<strong>${fmtYuan(hr.netMarginYuan)}</strong>
  `);
}

function attachChartHover(canvas, tooltipId, items, pad, plotW, htmlFn) {
  const tip = document.getElementById(tooltipId);
  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    if (x < pad.left || x > pad.left + plotW) {
      tip.classList.add('hidden');
      return;
    }
    const ratio = (x - pad.left) / plotW;
    const idx = Math.min(items.length - 1, Math.max(0, Math.round(ratio * (items.length - 1))));
    tip.innerHTML = htmlFn(items[idx]);
    tip.classList.remove('hidden');
    const left = Math.min(rect.width - 190, Math.max(8, x + 12));
    tip.style.left = `${left}px`;
    tip.style.top = '12px';
  };
  canvas.onmouseleave = () => tip.classList.add('hidden');
}

// ==================== P3：母线级 VPP + 独立储能 + 绿电直连渲染与图表 ====================

function renderVppEssTab(state) {
  const { vpp, storage } = state.p3;
  const vs = vpp.summary;
  const es = storage.summary;
  const st = storage.activeStation;

  document.getElementById('p3VppEssStrip').innerHTML = `
    <div class="strip-item">
      <span>6 座 220kV 母线聚合削峰</span>
      <strong style="color:var(--cyan);">${vs.totalDeclaredMw} / ${vs.totalRegisteredMw} MW</strong>
    </div>
    <div class="strip-item">
      <span>VPP 日净增收（扣客户分润后）</span>
      <strong class="num-pos">${fmtYuan(vs.totalNetProfitYuan)} <small style="font-size:11px;color:var(--text-dim);">(${vs.annualizedWan}万/年)</small></strong>
    </div>
    <div class="strip-item">
      <span>独立储能日净收益（含零售对冲）</span>
      <strong class="${es.netProfitYuan >= 0 ? 'num-pos' : 'num-neg'}">${fmtYuan(es.netProfitYuan)} <small style="font-size:11px;color:var(--text-dim);">(${es.annualizedWan}万/年)</small></strong>
    </div>
    <div class="strip-item">
      <span>储能等效日循环 / SOC 护栏</span>
      <strong>${es.dailyCycles} / ${st.maxDailyCycles} 次 · [${st.socMinPct}%–${st.socMaxPct}%]</strong>
    </div>
  `;

  document.getElementById('vppWaterTag').textContent = `${state.waterRule.name} · 触发价 ¥${vpp.activeTriggerPrice}/MWh（自动基准 ¥${vpp.autoTriggerPrice}）`;
  const trigInput = document.getElementById('vppTriggerInput');
  if (document.activeElement !== trigInput) {
    trigInput.value = vpp.config.triggerPriceYuan ?? '';
    trigInput.placeholder = `自动 ${vpp.autoTriggerPrice}`;
  }
  document.getElementById('vppShareSlider').value = vpp.config.customerSharePct;
  document.getElementById('vppShareVal').textContent = `${vpp.config.customerSharePct}%`;
  document.getElementById('vppValleyFillChk').checked = vpp.config.enableValleyFill;

  document.getElementById('vppBusFilterBtns').innerHTML = [
    `<button class="seg-btn ${vpp.config.selectedBusCode === 'ALL' ? 'active' : ''}" data-bus="ALL">全部 6 座母线</button>`,
    ...vpp.buses.map(
      (b) =>
        `<button class="seg-btn ${vpp.config.selectedBusCode === b.busCode ? 'active' : ''}" data-bus="${b.busCode}">${b.busName.replace('220kV', '')}</button>`
    ),
  ].join('');

  document.getElementById('vppBusBidList').innerHTML = vpp.buses
    .map(
      (b) => `
      <div class="vpp-bus-row" data-bus-code="${b.busCode}" data-response-mwh="${b.responseMwh}" data-net-profit="${b.netProfitYuan}">
        <div class="vpp-bus-top">
          <strong>${b.busName} · ${b.customerName}</strong>
          <span class="status-badge green">履约 ${b.complianceRatePct}%</span>
        </div>
        <div style="color:var(--text-dim);margin-bottom:5px;">${b.resourceMix}｜节点溢价 +¥${b.nodalPremiumYuanPerMwh}</div>
        <div class="vpp-bus-inputs">
          <label>
            <span>申报削峰(≤${b.maxRegulatedMw}MW)</span>
            <input type="number" class="vpp-mw-input" step="0.5" min="0" value="${b.declaredMw}" />
          </label>
          <label>
            <span>申报价格(0–800元)</span>
            <input type="number" class="vpp-px-input" step="1" value="${b.bidPriceYuanPerMwh}" />
          </label>
          <div style="text-align:right;">
            <span style="color:var(--text-dim);font-size:10px;">预计华能净收益</span><br/>
            <strong class="num-pos">${fmtYuan(b.netProfitYuan)}</strong>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  document.getElementById('vppFormulaAudit').textContent = `母线级 VPP 复算：${vpp.formulaAudit}`;

  // 独立储能控制区
  document.getElementById('essStationMeta').textContent = `${st.bus220kv} · ${st.status} · 往返效率 ${Math.round(st.roundTripEff * 100)}%`;
  document.getElementById('essStationBtns').innerHTML = storage.stations
    .map(
      (s) =>
        `<button class="seg-btn ${s.stationId === st.stationId ? 'active' : ''}" data-station="${s.stationId}">${s.bus220kv.replace('220kV', '')} ${s.ratedPowerMw}MW/${s.capacityMwh}MWh</button>`
    )
    .join('');

  document.querySelectorAll('#essModeBtns .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === storage.config.mode);
  });
  document.getElementById('essSpreadSlider').value = storage.config.minSpreadYuan;
  document.getElementById('essSpreadVal').textContent = `${storage.config.minSpreadYuan} 元`;

  document.getElementById('storageBreakdownBox').innerHTML = `
    <div class="audit-step">
      <div class="step-head"><span>1. 谷段充电购电成本</span><strong>${es.chargeMwh} MWh · 均价 ¥${es.avgChargePrice}</strong></div>
      <div class="step-formula">避开高价尖峰，锁定全天低谷与午间光伏下探时段充电</div>
    </div>
    <div class="audit-step">
      <div class="step-head"><span>2. 峰段放电价差毛利</span><strong class="num-pos">${fmtYuan(es.grossArbitrageYuan)}</strong></div>
      <div class="step-formula">放电 ${es.dischargeMwh} MWh（均价 ¥${es.avgDischargePrice}），等效峰谷价差 ¥${es.effectiveSpreadYuan}/MWh</div>
    </div>
    <div class="audit-step">
      <div class="step-head"><span>3. 电芯循环折旧成本</span><strong class="num-neg">-${fmtYuan(es.degradationCostYuan)}</strong></div>
      <div class="step-formula">${es.dischargeMwh} MWh × 折旧成本 ¥${st.degradationYuanPerMwh}/MWh（等效循环 ${es.dailyCycles} 次）</div>
    </div>
    <div class="audit-step">
      <div class="step-head"><span>4. 售电侧晚峰偏差对冲价值</span><strong class="num-pos">+${fmtYuan(es.retailHedgeSavingYuan)}</strong></div>
      <div class="step-formula">协同对冲 P1 零售晚峰现货缺口，合计日净创效 <strong>${fmtYuan(es.netProfitYuan)}</strong></div>
    </div>
  `;
  document.getElementById('storageFormulaAudit').textContent = `独立储能复算：${storage.formulaAudit}`;

  // 台账渲染
  document.getElementById('vppSubmissionsBody').innerHTML = vpp.submissions
    .map(
      (r) => `
      <tr>
        <td><strong>${r.bidNo}</strong></td>
        <td>${r.busCount} 座母线 / <strong>${r.totalShaveMw} MW</strong></td>
        <td>${r.totalResponseMwh} MWh</td>
        <td class="num-pos">${fmtYuan(r.estNetProfitYuan)}</td>
        <td>${r.operator}<br/><small style="color:var(--text-dim);">${r.signedAt}</small></td>
      </tr>
    `
    )
    .join('');

  document.getElementById('essSchedulesBody').innerHTML = storage.schedules
    .map(
      (r) => `
      <tr>
        <td><strong>${r.scheduleNo}</strong></td>
        <td>${r.stationName.replace('独立储能电站', '')}<br/><small style="color:var(--cyan);">${r.mode}</small></td>
        <td>充 ${r.chargeMwh} / 放 ${r.dischargeMwh}<br/><small style="color:var(--text-dim);">${r.dailyCycles} 循环</small></td>
        <td class="${r.estNetProfitYuan >= 0 ? 'num-pos' : 'num-neg'}">${fmtYuan(r.estNetProfitYuan)}</td>
        <td>${r.operator}<br/><small style="color:var(--text-dim);">${r.signedAt}</small></td>
      </tr>
    `
    )
    .join('');
}

function drawVppBusChart(state) {
  const canvas = document.getElementById('vppBusChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 24, right: 50, bottom: 26, left: 50 };
  const hours = state.p3.vpp.hourly24;

  const maxPos = Math.max(20, ...hours.map((x) => x.shaveMw)) * 1.18;
  const maxNeg = Math.max(15, ...hours.map((x) => x.fillMw)) * 1.25;
  const yMin = -Math.ceil(maxNeg / 10) * 10;
  const yMax = Math.ceil(maxPos / 10) * 10;

  drawGrid(ctx, pad, w, h, yMin, yMax, 4, '响应(MW)');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const yOf = (v) => pad.top + ((yMax - v) / (yMax - yMin)) * plotH;
  const zeroY = yOf(0);

  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(pad.left, zeroY);
  ctx.lineTo(w - pad.right, zeroY);
  ctx.stroke();

  const step = plotW / 24;
  const barW = Math.max(6, step * 0.6);

  hours.forEach((hr, i) => {
    const cx = pad.left + step * (i + 0.5);
    if (hr.shaveMw > 0) {
      const yTop = yOf(hr.shaveMw);
      ctx.fillStyle = 'rgba(34, 197, 94, 0.8)';
      ctx.fillRect(cx - barW / 2, yTop, barW, Math.max(2, zeroY - yTop));
    }
    if (hr.fillMw > 0) {
      const yBot = yOf(-hr.fillMw);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.8)';
      ctx.fillRect(cx - barW / 2, zeroY, barW, Math.max(2, yBot - zeroY));
    }
    if (i % 3 === 0) {
      ctx.fillStyle = '#8fb3d4';
      ctx.textAlign = 'center';
      ctx.font = '11px sans-serif';
      ctx.fillText(`${String(hr.hour).padStart(2, '0')}h`, cx, h - 7);
    }
  });

  // 右轴现货电价折线
  const pMax = Math.max(500, ...hours.map((x) => x.spotPrice)) * 1.1;
  const pyOf = (p) => pad.top + ((pMax - p) / pMax) * plotH;
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  hours.forEach((hr, i) => {
    const cx = pad.left + step * (i + 0.5);
    if (i === 0) ctx.moveTo(cx, pyOf(hr.spotPrice));
    else ctx.lineTo(cx, pyOf(hr.spotPrice));
  });
  ctx.stroke();

  ctx.fillStyle = '#f59e0b';
  ctx.textAlign = 'left';
  ctx.font = '11px sans-serif';
  ctx.fillText('电价', w - pad.right + 4, pad.top - 8);
  ctx.fillText(`${Math.round(pMax)}`, w - pad.right + 4, pad.top + 6);
  ctx.fillText('0', w - pad.right + 4, h - pad.bottom);

  attachChartHover(canvas, 'vppTooltip', hours, pad, plotW, (hr) => `
    <strong>${hr.label} 母线 VPP 响应</strong><br/>
    削峰响应：<strong style="color:#86efac;">+${hr.shaveMw} MW</strong>｜填谷 <strong style="color:#7dd3fc;">-${hr.fillMw} MW</strong><br/>
    现货电价：¥${hr.spotPrice}/MWh
  `);
}

function drawStorageChart(state) {
  const canvas = document.getElementById('storageChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 24, right: 50, bottom: 26, left: 50 };
  const ess = state.p3.storage;
  const hours = ess.hourly24;
  const maxP = Math.ceil((ess.activeStation.ratedPowerMw * 1.1) / 10) * 10;

  drawGrid(ctx, pad, w, h, -maxP, maxP, 4, '功率(MW)');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const yOfP = (v) => pad.top + ((maxP - v) / (2 * maxP)) * plotH;
  const yOfSoc = (soc) => pad.top + ((100 - soc) / 100) * plotH;
  const zeroY = yOfP(0);

  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.moveTo(pad.left, zeroY);
  ctx.lineTo(w - pad.right, zeroY);
  ctx.stroke();

  // SOC 10% / 90% 安全红线
  ctx.save();
  ctx.strokeStyle = 'rgba(244, 63, 94, 0.7)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  [ess.activeStation.socMaxPct, ess.activeStation.socMinPct].forEach((lim) => {
    const yl = yOfSoc(lim);
    ctx.beginPath();
    ctx.moveTo(pad.left, yl);
    ctx.lineTo(w - pad.right, yl);
    ctx.stroke();
  });
  ctx.restore();

  const step = plotW / 24;
  const barW = Math.max(6, step * 0.58);

  hours.forEach((hr, i) => {
    const cx = pad.left + step * (i + 0.5);
    if (hr.powerMw !== 0) {
      const yVal = yOfP(hr.powerMw);
      ctx.fillStyle = hr.powerMw > 0 ? 'rgba(34, 197, 94, 0.78)' : 'rgba(56, 189, 248, 0.78)';
      ctx.fillRect(cx - barW / 2, Math.min(yVal, zeroY), barW, Math.max(2, Math.abs(yVal - zeroY)));
    }
    if (i % 3 === 0) {
      ctx.fillStyle = '#8fb3d4';
      ctx.textAlign = 'center';
      ctx.font = '11px sans-serif';
      ctx.fillText(`${String(hr.hour).padStart(2, '0')}h`, cx, h - 7);
    }
  });

  // 右轴 SOC 曲线
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  hours.forEach((hr, i) => {
    const cx = pad.left + step * (i + 0.5);
    if (i === 0) ctx.moveTo(cx, yOfSoc(hr.socPct));
    else ctx.lineTo(cx, yOfSoc(hr.socPct));
  });
  ctx.stroke();

  ctx.fillStyle = '#22d3ee';
  ctx.textAlign = 'left';
  ctx.font = '11px sans-serif';
  ctx.fillText('SOC%', w - pad.right + 4, pad.top - 8);
  ctx.fillText('90%', w - pad.right + 4, yOfSoc(90) + 4);
  ctx.fillText('10%', w - pad.right + 4, yOfSoc(10) + 4);

  attachChartHover(canvas, 'storageTooltip', hours, pad, plotW, (hr) => `
    <strong>${hr.label} 储能调度</strong><br/>
    功率：<strong>${hr.powerMw > 0 ? `放电 +${hr.powerMw} MW` : hr.powerMw < 0 ? `充电 ${hr.powerMw} MW` : '待机 0 MW'}</strong><br/>
    SOC：<strong>${hr.socPct}%</strong>｜现货价 ¥${hr.spotPrice}/MWh<br/>
    时段现金流：${fmtYuan(hr.cashflowYuan)}
  `);
}

function renderGreenSynergyTab(state) {
  const { synergyOverview: ov, greenDirect: gd } = state.p3;
  const gs = gd.summary;
  const asset = gd.activeAsset;

  document.getElementById('synergyLoopGrid').innerHTML = ov.loopNodes
    .map(
      (n) => `
      <div class="synergy-node">
        <div class="sn-stage">${n.stage}</div>
        <div class="sn-metric">${n.metric}</div>
        <div class="sn-desc">${n.desc}</div>
      </div>
    `
    )
    .join('');

  document.getElementById('synergyOverviewStrip').innerHTML = `
    <div class="strip-item">
      <span>P3 发-售-储-荷日综合新增创效</span>
      <strong class="num-pos">${fmtYuan(ov.dailyTotalSynergyYuan)}</strong>
    </div>
    <div class="strip-item">
      <span>P3 年化增量创效潜力</span>
      <strong style="color:var(--cyan);">${fmtNum(ov.annualizedTotalWan, 1)} 万元/年</strong>
    </div>
    <div class="strip-item">
      <span>可调柔性资源总容量（VPP + 储能）</span>
      <strong>${ov.flexibleResourceMw} MW</strong>
    </div>
    <div class="strip-item">
      <span>直连绿电日减排 CO₂</span>
      <strong class="num-pos">${ov.dailyCo2ReducedTon} tCO₂/日</strong>
    </div>
  `;

  document.getElementById('greenAssetMeta').textContent = `${asset.sources} ｜ 专线容量上限 ${asset.lineCapMw} MW ｜ 协同 ${gd.linkedStorageName.replace('独立储能电站', '')}`;
  document.getElementById('greenAssetBtns').innerHTML = gd.assets
    .map(
      (a) =>
        `<button class="seg-btn ${a.assetId === asset.assetId ? 'active' : ''}" data-asset="${a.assetId}">${a.customerName.slice(0, 8)} (${a.bus220kv.replace('220kV', '')})</button>`
    )
    .join('');

  document.getElementById('greenRatioSlider').value = gd.config.targetGreenRatioPct;
  document.getElementById('greenRatioVal').textContent = `${gd.config.targetGreenRatioPct}%`;
  document.getElementById('greenFirmingChk').checked = gd.config.withStorageFirming;

  document.getElementById('greenValueBox').innerHTML = `
    <div class="audit-step">
      <div class="step-head"><span>1. 绿电时空匹配率（储能协同前后）</span><strong class="num-pos">${gs.rawMatchRatePct}% → ${gs.matchRatePct}% (+${gs.matchLiftPct}pt)</strong></div>
      <div class="step-formula">直连绿电 ${gs.directGreenMwh} / 目标 ${gs.totalTargetGreenMwh} MWh；储能吸收午间余电 ${gs.storageAbsorbMwh} MWh、晚峰释放 ${gs.storageReleaseMwh} MWh</div>
    </div>
    <div class="audit-step">
      <div class="step-head"><span>2. 减少弃水弃光 &amp; 核发绿证（GEC）</span><strong style="color:var(--cyan);">${gs.curtailedSavedMwh} MWh · ${gs.gecCount} 张绿证</strong></div>
      <div class="step-formula">对应碳减排 ${gs.co2ReducedTon} tCO₂，支撑大客户出口绿电碳足迹溯源</div>
    </div>
    <div class="audit-step">
      <div class="step-head"><span>3. 绿电溢价 + 绿证综合收益</span><strong class="num-pos">${fmtYuan(gs.greenPremiumRevYuan + gs.gecRevYuan)}</strong></div>
      <div class="step-formula">绿电溢价 ¥${gs.greenPremiumRevYuan.toLocaleString()}（均价 ¥${gs.greenContractPrice}）+ 绿证收益 ¥${gs.gecRevYuan.toLocaleString()}</div>
    </div>
    <div class="audit-step">
      <div class="step-head"><span>4. 扣储能平抑成本后日净创效</span><strong class="num-pos">${fmtYuan(gs.netValueYuan)}（${gs.annualizedWan}万/年）</strong></div>
      <div class="step-formula">扣除储能绿电平抑折旧成本 ¥${gs.firmingCostYuan.toLocaleString()}</div>
    </div>
  `;
  document.getElementById('greenFormulaAudit').textContent = `绿电直连复算：${gd.formulaAudit}`;

  document.getElementById('greenBidsBody').innerHTML = gd.bids
    .map(
      (b) => `
      <tr>
        <td><strong>${b.bidNo}</strong></td>
        <td><strong>${b.customerName}</strong><br/><small style="color:var(--text-dim);">${b.bus220kv}</small></td>
        <td>目标 ${b.targetGreenRatioPct}%<br/><small style="color:var(--cyan);">匹配率 ${b.matchRatePct}%</small></td>
        <td>${b.directGreenMwh} MWh<br/><small style="color:#86efac;">${b.gecCount} 张 GEC</small></td>
        <td class="num-pos">${fmtYuan(b.estNetValueYuan)}</td>
        <td>${b.operator}<br/><small style="color:var(--text-dim);">${b.status}（${b.signedAt}）</small></td>
      </tr>
    `
    )
    .join('');
}

function drawGreenDirectChart(state) {
  const canvas = document.getElementById('greenDirectChart');
  const env = prepCanvas(canvas);
  if (!env) return;
  const { ctx, w, h } = env;
  const pad = { top: 24, right: 24, bottom: 26, left: 50 };
  const hours = state.p3.greenDirect.hourly24;
  const yMax = Math.ceil((Math.max(...hours.map((x) => Math.max(x.totalGenMw, x.loadMw, x.declaredDirectMw))) * 1.15) / 20) * 20;

  drawGrid(ctx, pad, w, h, 0, yMax, 4, '功率(MW)');
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const xOf = (i) => pad.left + (i / 23) * plotW;
  const yOf = (v) => pad.top + ((yMax - v) / yMax) * plotH;

  const drawStackedArea = (topFn, botFn, fill) => {
    ctx.beginPath();
    hours.forEach((hr, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(topFn(hr))) : ctx.lineTo(xOf(i), yOf(topFn(hr)))));
    for (let i = hours.length - 1; i >= 0; i -= 1) {
      ctx.lineTo(xOf(i), yOf(botFn(hours[i])));
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };

  // 水电 + 风电 + 光伏 堆叠面积图
  drawStackedArea((hr) => hr.hydroMw, () => 0, 'rgba(14, 165, 233, 0.36)');
  drawStackedArea((hr) => hr.hydroMw + hr.windMw, (hr) => hr.hydroMw, 'rgba(52, 211, 153, 0.34)');
  drawStackedArea((hr) => hr.totalGenMw, (hr) => hr.hydroMw + hr.windMw, 'rgba(250, 204, 21, 0.38)');

  // X 轴标签
  ctx.fillStyle = '#8fb3d4';
  ctx.textAlign = 'center';
  ctx.font = '11px sans-serif';
  hours.forEach((hr, i) => {
    if (i % 3 === 0) ctx.fillText(`${String(hr.hour).padStart(2, '0')}h`, xOf(i), h - 7);
  });

  // 客户目标绿电负荷线（青色）
  ctx.strokeStyle = '#22d3ee';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  hours.forEach((hr, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(hr.targetGreenMw)) : ctx.lineTo(xOf(i), yOf(hr.targetGreenMw))));
  ctx.stroke();

  // 储能平抑后最终申报直连绿电曲线（琥珀色实线）
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  hours.forEach((hr, i) => (i === 0 ? ctx.moveTo(xOf(i), yOf(hr.declaredDirectMw)) : ctx.lineTo(xOf(i), yOf(hr.declaredDirectMw))));
  ctx.stroke();

  attachChartHover(canvas, 'greenTooltip', hours, pad, plotW, (hr) => `
    <strong>${hr.label} 绿电直连匹配</strong><br/>
    水电 ${hr.hydroMw} + 风电 ${hr.windMw} + 光伏 ${hr.solarMw} = <strong>${hr.totalGenMw} MW</strong><br/>
    目标绿电负荷：${hr.targetGreenMw} MW｜申报直连：<strong style="color:#fbbf24;">${hr.declaredDirectMw} MW</strong><br/>
    储能协同：${hr.storageAbsorbMw > 0 ? `吸纳余电 ${hr.storageAbsorbMw} MW` : hr.storageReleaseMw > 0 ? `释放补缺 ${hr.storageReleaseMw} MW` : '平衡'}
  `);
}

function setupP3Actions() {
  // VPP 母线过滤切换
  document.getElementById('vppBusFilterBtns').addEventListener('click', async (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    try {
      const res = await api('/api/p3/vpp/optimize', 'POST', { selectedBusCode: btn.dataset.bus });
      appState = res.state;
      renderAll(appState);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // VPP 触发价/分润/填谷参数重算
  const vppShare = document.getElementById('vppShareSlider');
  vppShare.addEventListener('input', () => {
    document.getElementById('vppShareVal').textContent = `${vppShare.value}%`;
  });

  const recalcVpp = async () => {
    const rawTrig = document.getElementById('vppTriggerInput').value.trim();
    try {
      const res = await api('/api/p3/vpp/optimize', 'POST', {
        triggerPriceYuan: rawTrig === '' ? null : Number(rawTrig),
        customerSharePct: Number(vppShare.value),
        enableValleyFill: document.getElementById('vppValleyFillChk').checked,
      });
      appState = res.state;
      renderAll(appState);
      showToast('已按 220kV 母线重新求解 VPP 削峰填谷策略');
    } catch (err) {
      showToast(err.message, true);
    }
  };
  document.getElementById('vppRecalcBtn').addEventListener('click', recalcVpp);
  vppShare.addEventListener('change', recalcVpp);
  document.getElementById('vppValleyFillChk').addEventListener('change', recalcVpp);

  // VPP 按母线拆分签批写回
  document.getElementById('vppSubmitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const busBids = Array.from(document.querySelectorAll('#vppBusBidList .vpp-bus-row')).map((row) => ({
      busCode: row.dataset.busCode,
      declaredMw: Number(row.querySelector('.vpp-mw-input').value),
      bidPriceYuanPerMwh: Number(row.querySelector('.vpp-px-input').value),
      responseMwh: Number(row.dataset.responseMwh),
      netProfitYuan: Number(row.dataset.netProfit),
    }));
    try {
      const res = await api('/api/p3/vpp/submit', 'POST', {
        busBids,
        operator: document.getElementById('vppOperator').value,
        comment: document.getElementById('vppComment').value,
      });
      appState = res.state;
      renderAll(appState);
      showToast(`母线级 VPP 签批报送成功：${res.receipt.bidNo}（${res.receipt.busCount}座母线 · ${res.receipt.totalShaveMw} MW）`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 独立储能电站 / 模式 / 价差阈值
  document.getElementById('essStationBtns').addEventListener('click', async (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    try {
      const res = await api('/api/p3/storage/optimize', 'POST', { stationId: btn.dataset.station });
      appState = res.state;
      renderAll(appState);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('essModeBtns').addEventListener('click', async (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    try {
      const res = await api('/api/p3/storage/optimize', 'POST', { mode: btn.dataset.mode });
      appState = res.state;
      renderAll(appState);
      showToast(`独立储能策略已切换至：${res.storage.modeLabel}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const essSlider = document.getElementById('essSpreadSlider');
  essSlider.addEventListener('input', () => {
    document.getElementById('essSpreadVal').textContent = `${essSlider.value} 元`;
  });
  essSlider.addEventListener('change', async () => {
    try {
      const res = await api('/api/p3/storage/optimize', 'POST', { minSpreadYuan: Number(essSlider.value) });
      appState = res.state;
      renderAll(appState);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById('storageSubmitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/p3/storage/submit', 'POST', {
        stationId: appState.p3.storage.activeStation.stationId,
        mode: appState.p3.storage.config.mode,
        operator: document.getElementById('essOperator').value,
        comment: document.getElementById('essComment').value,
      });
      appState = res.state;
      renderAll(appState);
      showToast(`独立储能日前计划签批成功：${res.receipt.scheduleNo}（循环 ${res.receipt.dailyCycles} 次）`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // 绿电直连客户切换 / 比例 / 储能协同
  document.getElementById('greenAssetBtns').addEventListener('click', async (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    try {
      const res = await api('/api/p3/green/optimize', 'POST', { assetId: btn.dataset.asset });
      appState = res.state;
      renderAll(appState);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  const greenSlider = document.getElementById('greenRatioSlider');
  greenSlider.addEventListener('input', () => {
    document.getElementById('greenRatioVal').textContent = `${greenSlider.value}%`;
  });
  const recalcGreen = async () => {
    try {
      const res = await api('/api/p3/green/optimize', 'POST', {
        targetGreenRatioPct: Number(greenSlider.value),
        withStorageFirming: document.getElementById('greenFirmingChk').checked,
      });
      appState = res.state;
      renderAll(appState);
    } catch (err) {
      showToast(err.message, true);
    }
  };
  greenSlider.addEventListener('change', recalcGreen);
  document.getElementById('greenFirmingChk').addEventListener('change', recalcGreen);

  document.getElementById('greenSubmitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await api('/api/p3/green/submit', 'POST', {
        assetId: appState.p3.greenDirect.activeAsset.assetId,
        targetGreenRatioPct: Number(greenSlider.value),
        withStorageFirming: document.getElementById('greenFirmingChk').checked,
        operator: document.getElementById('greenOperator').value,
        comment: document.getElementById('greenComment').value,
      });
      appState = res.state;
      renderAll(appState);
      showToast(`绿电直连曲线签批报送成功：${res.receipt.bidNo}（匹配率 ${res.receipt.matchRatePct}% · 绿证 ${res.receipt.gecCount} 张）`);
    } catch (err) {
      showToast(err.message, true);
    }
  });
}

async function init() {
  setupTabs();
  setupScenarioControls();
  setupActions();
  setupP2Actions();
  setupP3Actions();
  try {
    appState = await api('/api/state');
    renderAll(appState);
  } catch (err) {
    showToast(`初始化失败：${err.message}`, true);
  }
  window.addEventListener('resize', () => {
    if (appState) renderCharts(appState);
  });
}

init();
