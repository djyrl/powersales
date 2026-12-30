import { SICHUAN_RULES } from '../sor-core/marketAndGroupSor.mjs';

const PROFILE_META = {
  continuous_heavy: {
    clusterName: '连续重载型（高耗能基荷）',
    peakValleyRatio: 1.18,
    eveningSharePct: 16.8,
    curveRiskPremium: 1.8,
    tag: '基荷稳定·体量大',
  },
  evening_spike: {
    clusterName: '晚峰冲击型（高风险偏差）',
    peakValleyRatio: 1.68,
    eveningSharePct: 24.5,
    curveRiskPremium: 5.4,
    tag: '晚峰价差侵蚀高',
  },
  double_peak: {
    clusterName: '双峰制造型（工商业典型）',
    peakValleyRatio: 1.54,
    eveningSharePct: 20.6,
    curveRiskPremium: 3.1,
    tag: '早晚双峰·可控',
  },
  flat_baseload: {
    clusterName: '平稳算力型（优质基荷）',
    peakValleyRatio: 1.07,
    eveningSharePct: 16.1,
    curveRiskPremium: 0.9,
    tag: '最优曲线·低偏差',
  },
  commercial_peak: {
    clusterName: '午晚商业型（峰谷悬殊）',
    peakValleyRatio: 1.92,
    eveningSharePct: 22.8,
    curveRiskPremium: 4.3,
    tag: '午晚高价段占比高',
  },
};

const CREDIT_RESERVE = {
  AAA: 0.4,
  'AA+': 0.6,
  AA: 0.8,
  'AA-': 1.3,
  A: 2.1,
  BBB: 3.6,
};

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function createP2Agents({ sor, p1Engine }) {
  const portfolioPrefs = {
    riskProfile: 'balanced', // conservative | balanced | aggressive
    customTargetCoveragePct: null,
  };

  let lastRetailInput = {
    customerId: 'CUST-SC-02',
    customerName: '德阳特种合金冶炼公司',
    industry: '高耗能·冶金',
    profile: 'evening_spike',
    highEnergy: true,
    creditGrade: 'A',
    annualMwh: 1_140_000,
    linkedRatioPct: 80,
    floatSpread: 9.8,
  };

  function getRetailProfiles(p1State) {
    return p1State.customers.map((c) => {
      const sorCust = p1State.sorSnapshot.customers.find((sc) => sc.id === c.id);
      const profileKey = sorCust?.profile || 'double_peak';
      const meta = PROFILE_META[profileKey] || PROFILE_META.double_peak;
      const annualMwh = Math.round((sorCust?.baseDailyMwh || c.dailyForecastMwh) * 365);
      return {
        id: c.id,
        name: c.name,
        industry: c.industry,
        profile: profileKey,
        clusterName: meta.clusterName,
        peakValleyRatio: meta.peakValleyRatio,
        eveningSharePct: meta.eveningSharePct,
        curveRiskPremium: meta.curveRiskPremium,
        tag: meta.tag,
        highEnergy: c.highEnergy,
        creditGrade: c.creditGrade,
        floatSpread: c.floatSpread,
        annualMwh,
        dailyDeviationPct: c.deviationPct,
        unitMarginYuanPerMwh: c.unitMarginYuanPerMwh,
      };
    });
  }

  function simulateRetailPackage(input = {}) {
    const cfg = {
      customerId: input.customerId ?? lastRetailInput.customerId,
      customerName: String(input.customerName || lastRetailInput.customerName).trim(),
      industry: input.industry || lastRetailInput.industry,
      profile: PROFILE_META[input.profile] ? input.profile : lastRetailInput.profile,
      highEnergy: input.highEnergy !== undefined ? Boolean(input.highEnergy) : lastRetailInput.highEnergy,
      creditGrade: CREDIT_RESERVE[input.creditGrade] !== undefined ? input.creditGrade : lastRetailInput.creditGrade,
      annualMwh: clamp(Number(input.annualMwh) || lastRetailInput.annualMwh, 10_000, 5_000_000),
      linkedRatioPct: clamp(Number(input.linkedRatioPct) || 80, 50, 95),
      floatSpread: Number(input.floatSpread !== undefined ? input.floatSpread : lastRetailInput.floatSpread),
    };
    lastRetailInput = cfg;

    const meta = PROFILE_META[cfg.profile];
    const creditCost = CREDIT_RESERVE[cfg.creditGrade] ?? 1.2;
    const opsOverhead = 1.6; // 营销、交易手续费与资金占用成本（元/MWh）
    const spotUnhedgedRatio = (100 - cfg.linkedRatioPct) / 100;

    // 4 大代表性情景（年化权重：枯水常态35% + 枯水极端10% + 平水17% + 丰水38%）
    const scenarios = [
      {
        code: 'dry_normal',
        name: '枯水常态（1–4/12月）',
        weight: 0.35,
        spotMinusMidLong: 38,
        curveAmplifier: 1.15,
      },
      {
        code: 'dry_extreme',
        name: '枯水极端（寒潮现货+25%）',
        weight: 0.10,
        spotMinusMidLong: 118,
        curveAmplifier: 1.65,
      },
      {
        code: 'flat_normal',
        name: '平水均衡（5/11月）',
        weight: 0.17,
        spotMinusMidLong: 14,
        curveAmplifier: 0.95,
      },
      {
        code: 'wet_abundant',
        name: '丰水大发（6–10月）',
        weight: 0.38,
        spotMinusMidLong: -22,
        curveAmplifier: 0.65,
      },
    ];

    const scenarioResults = scenarios.map((sc) => {
      // 若零售套餐对现货敞口未完全传导（高耗能或固定高比例联动时，晚峰曲线偏差由售电公司承担部分价差）
      const unhedgedBasisCost =
        sc.spotMinusMidLong * (0.14 + spotUnhedgedRatio * 0.22) * (meta.eveningSharePct / 18.5);
      const shapeCost = meta.curveRiskPremium * sc.curveAmplifier * (cfg.highEnergy ? 1.08 : 0.95);
      const totalRiskCost = shapeCost + Math.max(-3.5, unhedgedBasisCost) + creditCost + opsOverhead;
      const unitMargin = Number((cfg.floatSpread - totalRiskCost).toFixed(2));
      const periodMwh = cfg.annualMwh * sc.weight;
      const marginWan = Number(((unitMargin * periodMwh) / 10000).toFixed(1));
      return {
        code: sc.code,
        name: sc.name,
        weightPct: Math.round(sc.weight * 100),
        curveAndBasisCost: Number((shapeCost + unhedgedBasisCost).toFixed(2)),
        unitMarginYuanPerMwh: unitMargin,
        marginWan,
      };
    });

    const expectedUnitMargin = Number(
      scenarioResults.reduce((s, r, idx) => s + r.unitMarginYuanPerMwh * scenarios[idx].weight, 0).toFixed(2)
    );
    const annualExpectedMarginWan = Number(((expectedUnitMargin * cfg.annualMwh) / 10000).toFixed(1));
    const extremeDryUnitMargin = scenarioResults.find((r) => r.code === 'dry_extreme').unitMarginYuanPerMwh;

    // 盈亏平衡浮动价 = 当前浮动价 - 预期度电毛利
    const breakEvenSpread = Number((cfg.floatSpread - expectedUnitMargin).toFixed(2));
    // 安全推荐浮动价：保证年化度电毛利 ≥ 4.5 元/MWh 且极端枯水亏损可控，同时严守 [2, 20]
    const rawRecMin = Math.max(breakEvenSpread + 4.0, breakEvenSpread + (extremeDryUnitMargin < -4 ? 6.0 : 4.0));
    const recMin = Number(clamp(rawRecMin, SICHUAN_RULES.retailFloatMin, SICHUAN_RULES.retailFloatMax).toFixed(1));
    const recMax = Number(clamp(recMin + 3.2, recMin, SICHUAN_RULES.retailFloatMax).toFixed(1));

    // 自动合同风控条款审查
    const ruleChecks = [];
    const spreadInRange =
      cfg.floatSpread >= SICHUAN_RULES.retailFloatMin && cfg.floatSpread <= SICHUAN_RULES.retailFloatMax;
    ruleChecks.push({
      code: 'RT-01',
      title: '四川零售浮动价监管区间（2–20 元/MWh）',
      status: spreadInRange ? 'PASS' : 'BLOCK',
      detail: spreadInRange
        ? `当前拟报价 +${cfg.floatSpread.toFixed(2)} 元/MWh，符合四川市场浮动限价规定`
        : `拟报价 ${cfg.floatSpread} 元/MWh 超出 [2, 20] 元/MWh 监管红线，系统将拒绝签批`,
    });

    ruleChecks.push({
      code: 'RT-02',
      title: '高耗能用户电价无上限专项条款',
      status: cfg.highEnergy ? 'WARN' : 'PASS',
      detail: cfg.highEnergy
        ? '该客户属高耗能行业：须在合同中明确中长期电价不设上限及枯水期现货联动传导机制'
        : '非高耗能常规工商业，按四川标准 24 时段联动+浮动范本签约',
    });

    ruleChecks.push({
      code: 'RT-03',
      title: '晚高峰偏差风险与毛利安全垫',
      status: expectedUnitMargin < 2.0 ? 'BLOCK' : extremeDryUnitMargin < -5 ? 'WARN' : 'PASS',
      detail:
        expectedUnitMargin < 2.0
          ? `预期年化度电毛利仅 ${expectedUnitMargin} 元/MWh（盈亏平衡点 ${breakEvenSpread} 元/MWh），存在倒挂风险`
          : extremeDryUnitMargin < -5
            ? `极端枯水情景度电毛利 ${extremeDryUnitMargin} 元/MWh，建议将浮动价上调至 ${recMin}–${recMax} 元/MWh 或附加晚峰偏差分摊条款`
            : `全水期加权毛利 ${expectedUnitMargin} 元/MWh，极端枯水承受力良好`,
    });

    const depositPct = cfg.creditGrade === 'AAA' ? 0 : cfg.creditGrade.startsWith('AA') ? 5 : 15;
    ruleChecks.push({
      code: 'RT-04',
      title: '信用评级与履约保函建议',
      status: depositPct >= 15 ? 'WARN' : 'PASS',
      detail: `信用等级 ${cfg.creditGrade}（信用准备成本 ${creditCost} 元/MWh），建议收取月电费 ${depositPct}% 履约保函/保证金`,
    });

    const riskLevel = ruleChecks.some((r) => r.status === 'BLOCK')
      ? 'HIGH'
      : ruleChecks.some((r) => r.status === 'WARN')
        ? 'MEDIUM'
        : 'LOW';

    return {
      input: cfg,
      profileMeta: meta,
      breakEvenSpread,
      recommendedRange: [recMin, recMax],
      expectedUnitMargin,
      annualExpectedMarginWan,
      extremeDryUnitMargin,
      riskLevel,
      scenarioResults,
      ruleChecks,
      formulaAudit: `年化预期毛利 = ${cfg.annualMwh.toLocaleString()} MWh × ${expectedUnitMargin} 元/MWh = ¥${annualExpectedMarginWan} 万元（含曲线成本、信用准备 ${creditCost} 与运维费 ${opsOverhead} 元/MWh）`,
    };
  }

  function optimizePortfolio(p1State, override = {}) {
    if (override.riskProfile && ['conservative', 'balanced', 'aggressive'].includes(override.riskProfile)) {
      portfolioPrefs.riskProfile = override.riskProfile;
      portfolioPrefs.customTargetCoveragePct = null;
    }
    if (override.customTargetCoveragePct !== undefined && override.customTargetCoveragePct !== null) {
      portfolioPrefs.customTargetCoveragePct = clamp(Number(override.customTargetCoveragePct), 80, 96);
    }

    const snap = p1State.sorSnapshot;
    const wr = p1State.waterRule;
    const forecastMonthlyMwh = p1State.compliance.forecastMonthlyMwh;
    const currentContractMwh = snap.totalContractMwh;
    const currentCoveragePct = Number(((currentContractMwh / Math.max(1, forecastMonthlyMwh)) * 100).toFixed(2));
    const avgSpot = p1State.shadowBillAudit.avgSpotPrice;
    const avgRetail = p1State.shadowBillAudit.avgRetailPrice;
    const weightedContract = snap.weightedContractPrice;
    const monthlyMarketMwh = SICHUAN_RULES.annualMarketScaleMwh / 12;
    const otherGroupMwh = snap.groupFinanceLedger.sameControllerOtherSalesMwh;

    // 各风险偏好的风险厌恶系数 lambda
    const lambdaMap = {
      conservative: 0.72,
      balanced: 0.42,
      aggressive: 0.18,
    };
    const lambda = lambdaMap[portfolioPrefs.riskProfile];

    // 现货不确定性标准差（枯水最大，丰水次之）
    const spotSigma =
      p1State.scenario.waterPeriod === 'dry' ? 88 : p1State.scenario.waterPeriod === 'flat' ? 54 : 38;
    // 新增月度/月内合约的边际成交价（贴近当前集中均价，略受仓位上升推高冲击成本）
    const baseNewContractPrice = Math.min(wr.midLongCap, Number((wr.centralizedAvgPrice + 1.8).toFixed(2)));

    function evaluateCoverage(covPct) {
      const targetMwh = Math.round((forecastMonthlyMwh * covPct) / 100);
      const deltaMwh = targetMwh - currentContractMwh;
      const effectiveContractMwh = Math.max(currentContractMwh, targetMwh);
      const addMwh = Math.max(0, deltaMwh);
      // 冲击滑点：单月大额补签略有边际推高，上限锁死水期限价
      const marginalPrice = Math.min(wr.midLongCap, baseNewContractPrice + (addMwh / forecastMonthlyMwh) * 18);
      const blendedContractPrice =
        effectiveContractMwh > 0
          ? (currentContractMwh * weightedContract + addMwh * marginalPrice) / effectiveContractMwh
          : weightedContract;

      const openSpotMwh = forecastMonthlyMwh - effectiveContractMwh;
      // 预期现货均价（考虑现货波动；若超买超过92%，在丰水低价时段会损失现货低价红利）
      const spotPurchaseCost = openSpotMwh * avgSpot;
      const contractPurchaseCost = effectiveContractMwh * blendedContractPrice;
      const retailRevenue = forecastMonthlyMwh * avgRetail;

      // 80% 红线考核罚金（若 covPct < 80）
      const min80Mwh = Math.ceil(forecastMonthlyMwh * SICHUAN_RULES.monthlyContractFloorRatio);
      const shortageMwh = Math.max(0, min80Mwh - targetMwh);
      const penaltyYuan = shortageMwh * wr.centralizedAvgPrice * SICHUAN_RULES.shortagePenaltyFactor;

      const expectedMarginYuan = retailRevenue - contractPurchaseCost - spotPurchaseCost - penaltyYuan;
      // CVaR95 在险损失（现货敞口绝对值 × 1.65σ + 未达80%罚金风险）
      const cvar95LossYuan = Math.abs(openSpotMwh) * spotSigma * 1.65 + penaltyYuan * 1.15;
      const utility = expectedMarginYuan - lambda * cvar95LossYuan;

      return {
        coveragePct: covPct,
        targetContractMwh: targetMwh,
        expectedMonthlyMarginWan: Number((expectedMarginYuan / 10000).toFixed(1)),
        cvar95LossWan: Number((cvar95LossYuan / 10000).toFixed(1)),
        penaltyWan: Number((penaltyYuan / 10000).toFixed(1)),
        utilityWan: Number((utility / 10000).toFixed(1)),
      };
    }

    const frontierPoints = [];
    for (let pct = 74; pct <= 96; pct += 2) {
      frontierPoints.push(evaluateCoverage(pct));
    }

    // 在满足 ≥80% 监管下限的区间内寻找效用最大点
    const feasible = frontierPoints.filter((pt) => pt.coveragePct >= 80);
    let optimalPoint = feasible[0];
    for (const pt of feasible) {
      if (pt.utilityWan > optimalPoint.utilityWan) {
        optimalPoint = pt;
      }
    }

    const chosenCoveragePct = portfolioPrefs.customTargetCoveragePct ?? optimalPoint.coveragePct;
    const chosenEval = evaluateCoverage(chosenCoveragePct);
    const currentEval = evaluateCoverage(currentCoveragePct);

    const neededAddMwh = Math.max(0, Math.round((chosenEval.targetContractMwh - currentContractMwh) / 500) * 500);

    // 拆分为 3 个四川市场执行通道（双边 / 集中 / 月内连续开市）
    const splitWeights =
      portfolioPrefs.riskProfile === 'conservative'
        ? [0.55, 0.30, 0.15]
        : portfolioPrefs.riskProfile === 'balanced'
          ? [0.40, 0.35, 0.25]
          : [0.20, 0.35, 0.45];

    const v1 = Math.round((neededAddMwh * splitWeights[0]) / 500) * 500;
    const v2 = Math.round((neededAddMwh * splitWeights[1]) / 500) * 500;
    const v3 = Math.max(0, neededAddMwh - v1 - v2);

    const legs = [
      {
        channelCode: 'MONTHLY_BILATERAL',
        channelName: '月度双边协商（锁价底仓）',
        volumeMwh: v1,
        limitPrice: Number(Math.min(wr.midLongCap, wr.centralizedAvgPrice - 1.5).toFixed(2)),
        rationale: '对接华能在川水/火电厂及省内大发电集团，优先锁定低价底仓',
      },
      {
        channelCode: 'MONTHLY_CENTRALIZED',
        channelName: '月度常规直购集中交易',
        volumeMwh: v2,
        limitPrice: Number(Math.min(wr.midLongCap, wr.centralizedAvgPrice + 1.2).toFixed(2)),
        rationale: '通过集中竞价快速填平 80% 考核缺口，成交确定性最高',
      },
      {
        channelCode: 'INTRADAY_CONTINUOUS',
        channelName: '月内连续开市（自然日滚动）',
        volumeMwh: v3,
        limitPrice: Number(Math.min(wr.midLongCap, wr.centralizedAvgPrice + 3.2).toFixed(2)),
        rationale: '保留月内灵活挂摘牌弹性，应对来水与寒潮/高温短期负荷突变',
      },
    ];

    const projectedSharePct = Number(
      (((otherGroupMwh + currentContractMwh + neededAddMwh) / monthlyMarketMwh) * 100).toFixed(2)
    );

    const profileLabel =
      portfolioPrefs.riskProfile === 'conservative'
        ? '保守避险（最低 CVaR95）'
        : portfolioPrefs.riskProfile === 'balanced'
          ? '稳健均衡（推荐最优前沿）'
          : '积极套利（保留现货弹性）';

    return {
      riskProfile: portfolioPrefs.riskProfile,
      profileLabel,
      customTargetCoveragePct: portfolioPrefs.customTargetCoveragePct,
      waterPeriodName: wr.name,
      seasonalCap: wr.midLongCap,
      current: {
        coveragePct: currentCoveragePct,
        contractMwh: currentContractMwh,
        expectedMonthlyMarginWan: currentEval.expectedMonthlyMarginWan,
        cvar95LossWan: currentEval.cvar95LossWan,
        penaltyWan: currentEval.penaltyWan,
      },
      recommended: {
        coveragePct: chosenCoveragePct,
        aiOptimalCoveragePct: optimalPoint.coveragePct,
        targetContractMwh: currentContractMwh + neededAddMwh,
        neededAddMwh,
        expectedMonthlyMarginWan: chosenEval.expectedMonthlyMarginWan,
        cvar95LossWan: chosenEval.cvar95LossWan,
        penaltyWan: chosenEval.penaltyWan,
        marginUpliftWan: Number((chosenEval.expectedMonthlyMarginWan - currentEval.expectedMonthlyMarginWan).toFixed(1)),
        cvarReductionWan: Number((currentEval.cvar95LossWan - chosenEval.cvar95LossWan).toFixed(1)),
        projectedSameControllerSharePct: projectedSharePct,
      },
      legs,
      frontierPoints,
      explanation:
        neededAddMwh > 0
          ? `在${wr.name}下，将签约覆盖率从 ${currentCoveragePct}% 优化至 ${chosenCoveragePct}%（分三通道增持 ${neededAddMwh.toLocaleString()} MWh），预计月度净毛利提升 ${Number(
              (chosenEval.expectedMonthlyMarginWan - currentEval.expectedMonthlyMarginWan).toFixed(1)
            )} 万元，极端情景 CVaR95 风险敞口压降 ${Number(
              (currentEval.cvar95LossWan - chosenEval.cvar95LossWan).toFixed(1)
            )} 万元。`
          : `当前持仓覆盖率（${currentCoveragePct}%）已达到或超过目标仓位（${chosenCoveragePct}%），建议暂不追加大额合约，仅通过月内连续开市动态微调。`,
    };
  }

  return {
    getP2State(p1State) {
      return {
        retailProfiles: getRetailProfiles(p1State),
        retailSimulation: simulateRetailPackage(lastRetailInput),
        retailQuotes: p1State.sorSnapshot.retailQuotes || [],
        portfolio: optimizePortfolio(p1State),
      };
    },

    simulateRetail(input) {
      return simulateRetailPackage(input);
    },

    approveRetailQuote({ input, operator, comment }) {
      const sim = simulateRetailPackage(input || lastRetailInput);
      const quote = sor.recordRetailQuote({
        customerName: sim.input.customerName,
        industry: sim.input.industry,
        highEnergy: sim.input.highEnergy,
        annualMwh: sim.input.annualMwh,
        linkedRatioPct: sim.input.linkedRatioPct,
        floatSpread: sim.input.floatSpread,
        expectedUnitMargin: sim.expectedUnitMargin,
        annualExpectedMarginWan: sim.annualExpectedMarginWan,
        riskLevel: sim.riskLevel,
        operator,
        comment,
      });
      p1Engine.recordExternalTrace(
        'SoE（P2零售精算签批）',
        'SoR（营销零售合同库）',
        `${quote.operator} 签批大客户报价单 ${quote.quoteNo}（${quote.customerName}｜浮动 +${quote.floatSpread} 元/MWh｜年预期毛利 ${quote.annualExpectedMarginWan} 万元）`,
        'SUCCESS'
      );
      return { quote, simulation: sim };
    },

    optimizePortfolioForCurrent(override) {
      const p1State = p1Engine.getState();
      return optimizePortfolio(p1State, override);
    },

    executePortfolioPlan({ riskProfile, customTargetCoveragePct, legs, operator, comment }) {
      const p1State = p1Engine.getState();
      const plan = optimizePortfolio(p1State, { riskProfile, customTargetCoveragePct });
      const finalLegs = Array.isArray(legs) && legs.length > 0 ? legs : plan.legs;
      const reviewer = (operator || '首席交易员 · 陈工').trim();

      const orders = sor.recordPortfolioOrders({
        waterPeriod: p1State.scenario.waterPeriod,
        legs: finalLegs,
        operator: reviewer,
        strategyName: plan.profileLabel,
      });

      const totalVol = orders.reduce((s, o) => s + o.volumeMwh, 0);
      p1Engine.recordExternalTrace(
        'SoI（P2仓位运筹执行）',
        'SoR（四川交易合约底账）',
        `${reviewer} 签批【${plan.profileLabel}】组合策略，受控写入 ${orders.length} 笔合约（合计 +${totalVol.toLocaleString()} MWh，意见：${
          comment || '符合有效前沿最优解'
        }）`,
        'SUCCESS'
      );

      return { orders, plan };
    },
  };
}
