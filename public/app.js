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
      requestAnimationFrame(() => renderCharts(appState));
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

async function init() {
  setupTabs();
  setupScenarioControls();
  setupActions();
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
