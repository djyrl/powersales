import { SICHUAN_RULES } from '../sor-core/marketAndGroupSor.mjs';

function seededRand(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function formatSlot(idx) {
  const hh = String(Math.floor(idx / 4)).padStart(2, '0');
  const mm = String((idx % 4) * 15).padStart(2, '0');
  return `${hh}:${mm}`;
}

function nowStr() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

// 不同客户群 96 点归一化日负荷形态因子（均值约为 1.0）
function profileShape(profile, hour) {
  if (profile === 'continuous_heavy') {
    return 0.96 + 0.06 * Math.sin(((hour - 6) / 24) * Math.PI * 2) + (hour >= 18 && hour <= 21 ? 0.05 : 0);
  }
  if (profile === 'evening_spike') {
    const base = 0.88 + 0.1 * Math.sin(((hour - 8) / 24) * Math.PI * 2);
    const spike = hour >= 17.5 && hour <= 21.5 ? 0.28 : hour >= 9 && hour <= 11.5 ? 0.12 : 0;
    return base + spike;
  }
  if (profile === 'double_peak') {
    const mPeak = Math.exp(-Math.pow((hour - 10.5) / 2.6, 2)) * 0.34;
    const ePeak = Math.exp(-Math.pow((hour - 19.5) / 2.4, 2)) * 0.38;
    return 0.78 + mPeak + ePeak;
  }
  if (profile === 'flat_baseload') {
    return 0.98 + 0.03 * Math.sin(((hour - 12) / 24) * Math.PI * 2);
  }
  // commercial_peak
  const day = Math.exp(-Math.pow((hour - 14.5) / 4.2, 2)) * 0.58;
  const eve = Math.exp(-Math.pow((hour - 20.0) / 2.0, 2)) * 0.32;
  return 0.56 + day + eve;
}

export function createP1Engine(sor) {
  let proposalSeq = 101;
  let traceSeq = 12;

  const scenario = {
    waterPeriod: 'dry', // dry | flat | wet
    loadShockPct: 0, // -15 ~ +20 (%)
    inflowShockPct: 0, // -25 ~ +25 (%) 流域来水偏离
    priceVolatilityPct: 0, // -15 ~ +25 (%) 现货价格波动扰动
    wetSupplyDemandRatio: 1.12, // 丰水期用于验证 ≤1.01 触发市场力缓解
    currentSlotIndex: 60, // 模拟当日已实测至 15:00（第 60 个 15 分钟点）
    settleDate: '2026-12-30',
  };

  const proposals = [];
  const traces = [
    {
      id: 'TR-0012',
      time: '2026-12-30 15:00:12',
      from: 'SoI（合规红线引擎）',
      to: 'SoE（交易员工作台）',
      event: '检测到 12 月枯水期签约覆盖率 78.61% 低于 80% 红线，已自动生成月内补签草案待人工签批',
      level: 'ALERT',
    },
    {
      id: 'TR-0011',
      time: '2026-12-30 15:00:05',
      from: 'SoI（影子日清引擎）',
      to: 'SoE（日清审计台）',
      event: '完成 2026-12-30 截至 15:00 的 60 个 15 分钟点位影子日清滚动复算，实时暴露晚高峰现货敞口风险',
      level: 'WARN',
    },
    {
      id: 'TR-0010',
      time: '2026-12-30 14:55:00',
      from: 'SoR（四川交易中心+集团ERP）',
      to: 'SoI（时空数据底座）',
      event: '完成 T+5min 只读镜像同步：月度合约台账 348,500 MWh、集团财务 2026-11 月结底账',
      level: 'INFO',
    },
  ];

  function pushTrace(from, to, event, level = 'INFO') {
    traceSeq += 1;
    traces.unshift({
      id: `TR-${String(traceSeq).padStart(4, '0')}`,
      time: nowStr(),
      from,
      to,
      event,
      level,
    });
    if (traces.length > 35) traces.pop();
  }

  function computeFullModel() {
    const snap = sor.getSnapshot(scenario.waterPeriod);
    const waterRule = snap.waterRule;
    const daysInMonth = scenario.waterPeriod === 'dry' ? 31 : scenario.waterPeriod === 'flat' ? 30 : 31;

    const seedBase =
      (scenario.waterPeriod === 'dry' ? 101 : scenario.waterPeriod === 'flat' ? 202 : 303) +
      Math.round(scenario.loadShockPct * 13) +
      Math.round(scenario.inflowShockPct * 17) +
      Math.round(scenario.priceVolatilityPct * 29);
    const rand = seededRand(seedBase);

    const loadFactor = 1 + scenario.loadShockPct / 100;
    const inflowFactor = 1 + scenario.inflowShockPct / 100;
    const priceFactor = 1 + scenario.priceVolatilityPct / 100;

    // 丰水期供需紧平衡触发市场力缓解判定
    const mitigationActive =
      waterRule.marketPowerMitigation ||
      (scenario.waterPeriod === 'wet' && scenario.wetSupplyDemandRatio <= 1.01);

    const baseDailyTotalMwh = snap.customers.reduce((s, c) => s + c.baseDailyMwh, 0); // 14,300 MWh/天
    const forecastDailyMwh = baseDailyTotalMwh * loadFactor;
    const forecastMonthlyMwh = Math.round(forecastDailyMwh * daysInMonth);

    // 96 点（15分钟）时序计算
    const points96 = [];
    const hourly24 = Array.from({ length: 24 }, (_, h) => ({
      hour: h,
      label: `${String(h).padStart(2, '0')}:00`,
      contractMwh: 0,
      loadMwh: 0,
      deviationMwh: 0,
      spotPriceSum: 0,
      retailPriceYuanPerMwh: 0,
      contractCostYuan: 0,
      spotCostYuan: 0,
      retailRevenueYuan: 0,
      netMarginYuan: 0,
    }));

    const dailyContractMwh = snap.totalContractMwh / daysInMonth;
    const avgFloatSpread =
      snap.customers.reduce((s, c) => s + c.baseDailyMwh * c.floatSpread, 0) / baseDailyTotalMwh;

    // 预先计算每天负荷总形状权重以精确守恒
    const rawLoadWeights = [];
    let rawWeightSum = 0;
    for (let i = 0; i < 96; i++) {
      const hour = i / 4;
      let mw = 0;
      for (const c of snap.customers) {
        mw += (c.baseDailyMwh / 24) * profileShape(c.profile, hour);
      }
      rawLoadWeights.push(mw);
      rawWeightSum += mw;
    }

    let absPctErrSum = 0;
    let absPriceErrSum = 0;
    let insideBandCount = 0;

    // 逐客户日清统计
    const customerStats = snap.customers.map((c) => ({
      ...c,
      dailyForecastMwh: 0,
      dailyContractMwh: 0,
      dailyDeviationMwh: 0,
      dailyRevenueYuan: 0,
      dailyCostYuan: 0,
      dailyMarginYuan: 0,
      peakDeviationPct: 0,
    }));

    for (let i = 0; i < 96; i++) {
      const hour = i / 4;
      const hIdx = Math.floor(hour);
      const slot = formatSlot(i);

      // 慢漂 + 随机噪声 + 偶发真实毛刺（贴合真实工业负荷特性）
      const slowDrift = 1 + 0.018 * Math.sin((i / 96) * Math.PI * 2 + 0.4);
      const noise = (rand() - 0.5) * 0.036;
      const spike = i === 42 || i === 77 || i === 78 ? 0.055 * (rand() + 0.5) : 0;

      const forecastP50Mw = Number(
        (((rawLoadWeights[i] / rawWeightSum) * forecastDailyMwh * 4) * slowDrift).toFixed(1)
      );
      const bandWidthRatio = 0.042 + (hour >= 17 && hour <= 21 ? 0.025 : 0) + Math.abs(scenario.loadShockPct) * 0.0012;
      const forecastP10Mw = Number((forecastP50Mw * (1 - bandWidthRatio)).toFixed(1));
      const forecastP90Mw = Number((forecastP50Mw * (1 + bandWidthRatio)).toFixed(1));

      // 实测负荷（仅截至 currentSlotIndex 有真实采集值，后续为 null 但保留推演口径）
      const simulatedActualMw = Number((forecastP50Mw * (1 + noise + spike)).toFixed(1));
      const actualLoadMw = i < scenario.currentSlotIndex ? simulatedActualMw : null;

      // 华能在川电源群参考出力（水电基荷 + 午间光伏 + 晚峰燃机顶峰）
      const hydroBase = 420 * waterRule.hydroFactor * inflowFactor * (0.94 + 0.08 * Math.sin(((hour - 7) / 24) * Math.PI * 2));
      const pvCurve = hour >= 7.5 && hour <= 18.5 ? 115 * Math.pow(Math.sin(((hour - 7.5) / 11) * Math.PI), 1.4) : 0;
      const gasPeak = scenario.waterPeriod === 'dry' && hour >= 18 && hour <= 21.5 ? 145 : 35;
      const huanengGenMw = Number(Math.max(80, hydroBase + pvCurve + gasPeak + (rand() - 0.5) * 14).toFixed(1));

      // 四川现货统一结算点电价 96 点（午间光伏压低、晚高峰拉升、受来水与水期限价约束）
      const valleyDip = Math.exp(-Math.pow((hour - 13.0) / 2.2, 2)) * (scenario.waterPeriod === 'wet' ? 68 : 82);
      const morningBump = Math.exp(-Math.pow((hour - 10.2) / 1.8, 2)) * 54;
      const eveningPeak = Math.exp(-Math.pow((hour - 19.8) / 1.8, 2)) * (scenario.waterPeriod === 'dry' ? 148 : scenario.waterPeriod === 'flat' ? 96 : 52);
      const inflowPriceEffect = -scenario.inflowShockPct * 2.2; // 来水越枯价格越高
      const loadPriceEffect = scenario.loadShockPct * 2.6;
      const priceSpike = i === 78 || i === 79 ? 36 * rand() : 0;

      let rawSpotP50 =
        (waterRule.baseSpotAvg - valleyDip + morningBump + eveningPeak + inflowPriceEffect + loadPriceEffect) *
        priceFactor;
      if (mitigationActive && rawSpotP50 > waterRule.midLongCap * 1.18) {
        rawSpotP50 = waterRule.midLongCap * 1.18 + (rawSpotP50 - waterRule.midLongCap * 1.18) * 0.35;
      }
      const spotPriceP50 = Number(clamp(rawSpotP50, SICHUAN_RULES.spotFloorYuanPerMwh, SICHUAN_RULES.spotCapYuanPerMwh).toFixed(2));
      const pSpread = (scenario.waterPeriod === 'dry' ? 34 : 24) + (hour >= 18 && hour <= 21 ? 18 : 0);
      const spotPriceP10 = Number(clamp(spotPriceP50 - pSpread, 0, SICHUAN_RULES.spotCapYuanPerMwh).toFixed(2));
      const spotPriceP90 = Number(clamp(spotPriceP50 + pSpread * 1.15, 0, SICHUAN_RULES.spotCapYuanPerMwh).toFixed(2));
      const simActualPrice = Number(
        clamp(spotPriceP50 + (rand() - 0.48) * 26 + priceSpike, 0, SICHUAN_RULES.spotCapYuanPerMwh).toFixed(2)
      );
      const actualSpotPrice = i < scenario.currentSlotIndex ? simActualPrice : null;

      if (i < scenario.currentSlotIndex) {
        absPctErrSum += Math.abs(simulatedActualMw - forecastP50Mw) / Math.max(1, simulatedActualMw);
        absPriceErrSum += Math.abs(simActualPrice - spotPriceP50);
        if (simulatedActualMw >= forecastP10Mw && simulatedActualMw <= forecastP90Mw) {
          insideBandCount += 1;
        }
      }

      // 分时段合约分解与 15 分钟影子日清
      const usedLoadMw = actualLoadMw ?? forecastP50Mw;
      const usedSpotPrice = actualSpotPrice ?? spotPriceP50;
      const slotLoadMwh = usedLoadMw / 4;
      // 中长期合约按典型负荷基准曲线分解至 96 点（略有偏差以体现真实现货敞口）
      const slotContractMwh = (rawLoadWeights[i] / rawWeightSum) * dailyContractMwh;
      const slotDeviationMwh = slotLoadMwh - slotContractMwh;

      // 零售侧 24 时段联动价（80%联动中长期均价 + 20%联动现货）+ 零售浮动价（2-20元/MWh）
      const linkedPrice = snap.weightedContractPrice * 0.8 + usedSpotPrice * 0.2;
      const retailPrice = linkedPrice + avgFloatSpread;

      const contractCost = slotContractMwh * snap.weightedContractPrice;
      const spotCost = slotDeviationMwh * usedSpotPrice;
      const retailRevenue = slotLoadMwh * retailPrice;
      const slotMargin = retailRevenue - contractCost - spotCost;

      hourly24[hIdx].contractMwh += slotContractMwh;
      hourly24[hIdx].loadMwh += slotLoadMwh;
      hourly24[hIdx].deviationMwh += slotDeviationMwh;
      hourly24[hIdx].spotPriceSum += usedSpotPrice;
      hourly24[hIdx].retailPriceYuanPerMwh += retailPrice / 4;
      hourly24[hIdx].contractCostYuan += contractCost;
      hourly24[hIdx].spotCostYuan += spotCost;
      hourly24[hIdx].retailRevenueYuan += retailRevenue;
      hourly24[hIdx].netMarginYuan += slotMargin;

      // 分配到逐客户日清台账
      let slotCustWeightSum = 0;
      const custWeights = snap.customers.map((c) => {
        const w = (c.baseDailyMwh / 24) * profileShape(c.profile, hour);
        slotCustWeightSum += w;
        return w;
      });
      for (let ci = 0; ci < customerStats.length; ci++) {
        const share = custWeights[ci] / slotCustWeightSum;
        const cLoad = slotLoadMwh * share;
        // 高耗能与晚峰客户偏差略大
        const cContractRatio = customerStats[ci].profile === 'evening_spike' ? 0.94 : 1.01;
        const cContract = slotContractMwh * share * cContractRatio;
        const cDev = cLoad - cContract;
        const cRetailPrice = linkedPrice + customerStats[ci].floatSpread;
        const cRev = cLoad * cRetailPrice;
        const cCost = cContract * snap.weightedContractPrice + cDev * usedSpotPrice;
        customerStats[ci].dailyForecastMwh += cLoad;
        customerStats[ci].dailyContractMwh += cContract;
        customerStats[ci].dailyDeviationMwh += cDev;
        customerStats[ci].dailyRevenueYuan += cRev;
        customerStats[ci].dailyCostYuan += cCost;
        customerStats[ci].dailyMarginYuan += cRev - cCost;
      }

      points96.push({
        idx: i,
        slot,
        hour: hIdx,
        forecastP50Mw,
        forecastP10Mw,
        forecastP90Mw,
        actualLoadMw,
        huanengGenMw,
        spotPriceP50,
        spotPriceP10,
        spotPriceP90,
        actualSpotPrice,
        contractMw: Number((slotContractMwh * 4).toFixed(1)),
        retailPrice: Number(retailPrice.toFixed(2)),
        slotMarginYuan: Number(slotMargin.toFixed(0)),
      });
    }

    const formattedHourly24 = hourly24.map((h) => ({
      ...h,
      contractMwh: Number(h.contractMwh.toFixed(1)),
      loadMwh: Number(h.loadMwh.toFixed(1)),
      deviationMwh: Number(h.deviationMwh.toFixed(1)),
      avgSpotPrice: Number((h.spotPriceSum / 4).toFixed(2)),
      retailPriceYuanPerMwh: Number(h.retailPriceYuanPerMwh.toFixed(2)),
      contractCostYuan: Math.round(h.contractCostYuan),
      spotCostYuan: Math.round(h.spotCostYuan),
      retailRevenueYuan: Math.round(h.retailRevenueYuan),
      netMarginYuan: Math.round(h.netMarginYuan),
    }));

    const formattedCustomers = customerStats.map((c) => {
      const unitMargin = c.dailyForecastMwh > 0 ? c.dailyMarginYuan / c.dailyForecastMwh : 0;
      const devRatio = c.dailyForecastMwh > 0 ? (c.dailyDeviationMwh / c.dailyForecastMwh) * 100 : 0;
      return {
        id: c.id,
        name: c.name,
        industry: c.industry,
        highEnergy: c.highEnergy,
        packageType: c.packageType,
        floatSpread: c.floatSpread,
        creditGrade: c.creditGrade,
        bus220kv: c.bus220kv,
        dailyForecastMwh: Number(c.dailyForecastMwh.toFixed(1)),
        dailyContractMwh: Number(c.dailyContractMwh.toFixed(1)),
        dailyDeviationMwh: Number(c.dailyDeviationMwh.toFixed(1)),
        deviationPct: Number(devRatio.toFixed(1)),
        dailyRevenueYuan: Math.round(c.dailyRevenueYuan),
        dailyCostYuan: Math.round(c.dailyCostYuan),
        dailyMarginYuan: Math.round(c.dailyMarginYuan),
        unitMarginYuanPerMwh: Number(unitMargin.toFixed(2)),
      };
    });

    // 红线与合规测算
    const coverageRatio = snap.totalContractMwh / Math.max(1, forecastMonthlyMwh);
    const minRequiredContractMwh = Math.ceil(forecastMonthlyMwh * SICHUAN_RULES.monthlyContractFloorRatio);
    const shortageMwh = Math.max(0, minRequiredContractMwh - snap.totalContractMwh);
    const estimatedPenaltyYuan = Math.round(
      shortageMwh * waterRule.centralizedAvgPrice * SICHUAN_RULES.shortagePenaltyFactor
    );

    const monthlyMarketMwh = SICHUAN_RULES.annualMarketScaleMwh / 12;
    const sameControllerTotalMwh = snap.groupFinanceLedger.sameControllerOtherSalesMwh + snap.totalContractMwh;
    const sameControllerShare = sameControllerTotalMwh / monthlyMarketMwh;

    // 每日影子日清汇总
    const dailyLoadMwh = formattedHourly24.reduce((s, h) => s + h.loadMwh, 0);
    const dailyContractSumMwh = formattedHourly24.reduce((s, h) => s + h.contractMwh, 0);
    const dailyDeviationMwh = formattedHourly24.reduce((s, h) => s + h.deviationMwh, 0);
    const dailyContractCostYuan = formattedHourly24.reduce((s, h) => s + h.contractCostYuan, 0);
    const dailySpotCostYuan = formattedHourly24.reduce((s, h) => s + h.spotCostYuan, 0);
    const dailyRetailRevenueYuan = formattedHourly24.reduce((s, h) => s + h.retailRevenueYuan, 0);
    const dailyGrossMarginYuan = dailyRetailRevenueYuan - dailyContractCostYuan - dailySpotCostYuan;
    const dailyPenaltyReserveYuan = Math.round(estimatedPenaltyYuan / daysInMonth);
    const dailyNetMarginAfterReserveYuan = dailyGrossMarginYuan - dailyPenaltyReserveYuan;

    // 风险防控等级（低 / 中 / 高）
    let riskLevel = 'LOW';
    let riskLabel = '低风险（合规绿灯）';
    const riskReasons = [];
    if (coverageRatio < SICHUAN_RULES.monthlyContractFloorRatio) {
      riskLevel = 'HIGH';
      riskLabel = '高风险（跌破80%签约红线）';
      riskReasons.push(
        `当月签约覆盖率 ${(coverageRatio * 100).toFixed(2)}% < 80.00%，缺口 ${shortageMwh.toLocaleString()} MWh，预计考核罚金 ¥${estimatedPenaltyYuan.toLocaleString()}`
      );
    } else if (coverageRatio < 0.82) {
      riskLevel = 'MEDIUM';
      riskLabel = '中风险（接近80%安全边界）';
      riskReasons.push(`当月签约覆盖率 ${(coverageRatio * 100).toFixed(2)}% 处于 80%–82% 预警缓冲区，负荷波动易击穿红线`);
    }
    if (sameControllerShare > SICHUAN_RULES.sameControllerCapRatio) {
      riskLevel = 'HIGH';
      riskLabel = '高风险（突破20%同控上限）';
      riskReasons.push(`同实控人签约占比 ${(sameControllerShare * 100).toFixed(2)}% > 20.00%`);
    } else if (sameControllerShare > 0.18) {
      if (riskLevel === 'LOW') {
        riskLevel = 'MEDIUM';
        riskLabel = '中风险（逼近20%同控红线）';
      }
      riskReasons.push(`同实控人签约占比 ${(sameControllerShare * 100).toFixed(2)}% 逼近 20% 限额`);
    }
    if (dailyGrossMarginYuan < 80000) {
      if (riskLevel === 'LOW') {
        riskLevel = 'MEDIUM';
        riskLabel = '中风险（现货价差侵蚀毛利）';
      }
      riskReasons.push(`今日现货偏差导致日净毛利降至 ¥${dailyGrossMarginYuan.toLocaleString()}，需关注晚高峰敞口`);
    }
    if (riskReasons.length === 0) {
      riskReasons.push('签约覆盖率、同控份额与当日影子日清毛利均在安全阈值内');
    }

    // 7日影子日清历史趋势（基于当日状态反推连贯 7 日）
    const dailyHistory7d = [];
    for (let d = 6; d >= 0; d--) {
      const dateNum = 30 - d;
      const dRand = seededRand(seedBase + d * 97);
      const isToday = d === 0;
      const dLoad = isToday ? dailyLoadMwh : dailyLoadMwh * (0.94 + dRand() * 0.1);
      const dContract = isToday ? dailyContractSumMwh : dailyContractSumMwh * (0.98 + dRand() * 0.04);
      const dDev = dLoad - dContract;
      const dSpot = isToday
        ? dailySpotCostYuan
        : Math.round(dDev * (waterRule.baseSpotAvg + (dRand() - 0.45) * 45));
      const dRev = isToday
        ? dailyRetailRevenueYuan
        : Math.round(dLoad * (snap.weightedContractPrice * 0.8 + waterRule.baseSpotAvg * 0.2 + avgFloatSpread));
      const dConCost = isToday ? dailyContractCostYuan : Math.round(dContract * snap.weightedContractPrice);
      const dGross = dRev - dConCost - dSpot;
      const dReserve = isToday ? dailyPenaltyReserveYuan : Math.round(dailyPenaltyReserveYuan * (0.85 + dRand() * 0.25));
      dailyHistory7d.push({
        date: `2026-12-${String(dateNum).padStart(2, '0')}`,
        isToday,
        loadMwh: Number(dLoad.toFixed(1)),
        contractMwh: Number(dContract.toFixed(1)),
        deviationMwh: Number(dDev.toFixed(1)),
        retailRevenueYuan: dRev,
        totalCostYuan: dConCost + dSpot,
        grossMarginYuan: dGross,
        penaltyReserveYuan: dReserve,
        netMarginYuan: dGross - dReserve,
        unitMarginYuanPerMwh: Number(((dGross - dReserve) / Math.max(1, dLoad)).toFixed(2)),
      });
    }

    const loadMapePct = Number(((absPctErrSum / scenario.currentSlotIndex) * 100).toFixed(2));
    const priceMaeYuan = Number((absPriceErrSum / scenario.currentSlotIndex).toFixed(2));
    const p90CoveragePct = Number(((insideBandCount / scenario.currentSlotIndex) * 100).toFixed(1));

    // 自动维护一条“待人工签批”补签策略草案（若当前跌破80%且没有待签批的同水期草案）
    const hasPendingForPeriod = proposals.some(
      (p) => p.status === 'PENDING_HUMAN_APPROVAL' && p.waterPeriod === scenario.waterPeriod
    );
    if (coverageRatio < 0.80 && !hasPendingForPeriod) {
      createProposalInternal({
        waterPeriod: scenario.waterPeriod,
        snap,
        waterRule,
        forecastMonthlyMwh,
        shortageMwh,
        estimatedPenaltyYuan,
        coverageRatio,
        trigger: '红线引擎自动触发（签约率跌破80%）',
      });
    }

    // 确定性复算账单（基数-公式-结果-敏感性）
    const shadowBillAudit = {
      settleDate: scenario.settleDate,
      waterPeriodName: waterRule.name,
      dailyLoadMwh: Number(dailyLoadMwh.toFixed(1)),
      dailyContractMwh: Number(dailyContractSumMwh.toFixed(1)),
      dailyDeviationMwh: Number(dailyDeviationMwh.toFixed(1)),
      weightedContractPrice: snap.weightedContractPrice,
      avgSpotPrice: Number(
        (formattedHourly24.reduce((s, h) => s + h.avgSpotPrice, 0) / 24).toFixed(2)
      ),
      avgRetailPrice: Number(
        (formattedHourly24.reduce((s, h) => s + h.retailPriceYuanPerMwh, 0) / 24).toFixed(2)
      ),
      dailyContractCostYuan,
      dailySpotCostYuan,
      dailyRetailRevenueYuan,
      dailyGrossMarginYuan,
      dailyPenaltyReserveYuan,
      dailyNetMarginAfterReserveYuan,
      unitNetMarginYuanPerMwh: Number((dailyNetMarginAfterReserveYuan / Math.max(1, dailyLoadMwh)).toFixed(2)),
      auditSteps: [
        {
          label: '① 零售端 24 时段收入（联动+浮动）',
          formula: `${dailyLoadMwh.toFixed(1)} MWh × 均价 ¥${(dailyRetailRevenueYuan / Math.max(1, dailyLoadMwh)).toFixed(2)}/MWh`,
          result: `¥${dailyRetailRevenueYuan.toLocaleString()}`,
        },
        {
          label: '② 中长期合约购电成本',
          formula: `${dailyContractSumMwh.toFixed(1)} MWh × 加权合约价 ¥${snap.weightedContractPrice.toFixed(2)}/MWh`,
          result: `-¥${dailyContractCostYuan.toLocaleString()}`,
        },
        {
          label: '③ 现货 15 分钟偏差结算净额',
          formula: `净偏差 ${dailyDeviationMwh >= 0 ? '+' : ''}${dailyDeviationMwh.toFixed(1)} MWh × 96点实时统一结算点电价`,
          result: `${dailySpotCostYuan >= 0 ? '-' : '+'}¥${Math.abs(dailySpotCostYuan).toLocaleString()}`,
        },
        {
          label: '④ 80% 签约红线考核日均准备金',
          formula:
            shortageMwh > 0
              ? `缺口 ${shortageMwh.toLocaleString()} MWh × 集中均价 ¥${waterRule.centralizedAvgPrice} × 60% ÷ ${daysInMonth}天`
              : '当月签约覆盖率 ≥ 80%，无需计提考核罚金准备金',
          result: shortageMwh > 0 ? `-¥${dailyPenaltyReserveYuan.toLocaleString()}` : '¥0',
        },
      ],
      sensitivityNote: `现货均价每上涨 +20 元/MWh，当前净敞口(${dailyDeviationMwh.toFixed(1)} MWh/日)将使单日毛利变化 ${
        dailyDeviationMwh > 0 ? '-' : '+'
      }¥${Math.abs(Math.round(dailyDeviationMwh * 20)).toLocaleString()}/日。`,
    };

    return {
      meta: {
        company: '四川华能能源销售有限公司',
        platformName: 'AI 原生电力交易与运营平台 · P1+P2+P3 全景闭环版',
        phaseDeliverables: [
          '多源时空数据底座',
          '96点负荷/电价概率预测',
          '每日影子日清账单',
          '80%签约红线与人工签批',
          'P2零售套餐智能精算Agent',
          'P2月度/月内仓位运筹助手',
          'P3母线级VPP聚合优化',
          'P3独立储能充放与偏差对冲',
          'P3绿电直连曲线申报优化',
        ],
        currentSlot: formatSlot(scenario.currentSlotIndex),
        generatedAt: nowStr(),
      },
      scenario: structuredClone(scenario),
      waterRule,
      mitigationActive,
      kpis: {
        coveragePct: Number((coverageRatio * 100).toFixed(2)),
        coverageTargetPct: 80.0,
        shortageMwh,
        estimatedPenaltyYuan,
        sameControllerSharePct: Number((sameControllerShare * 100).toFixed(2)),
        sameControllerCapPct: 20.0,
        dailyGrossMarginYuan,
        dailyNetMarginAfterReserveYuan,
        unitNetMarginYuanPerMwh: shadowBillAudit.unitNetMarginYuanPerMwh,
        loadMapePct,
        priceMaeYuan,
        p90CoveragePct,
        riskLevel,
        riskLabel,
        pendingProposals: proposals.filter((p) => p.status === 'PENDING_HUMAN_APPROVAL').length,
      },
      compliance: {
        riskLevel,
        riskLabel,
        riskReasons,
        forecastMonthlyMwh,
        totalContractMwh: snap.totalContractMwh,
        minRequiredContractMwh,
        shortageMwh,
        estimatedPenaltyYuan,
        penaltyFormula:
          shortageMwh > 0
            ? `${shortageMwh.toLocaleString()} MWh × ${waterRule.centralizedAvgPrice} 元/MWh × 60% = ¥${estimatedPenaltyYuan.toLocaleString()}`
            : '签约已达标（≥80%），预计考核罚金 ¥0',
        sameControllerTotalMwh,
        monthlyMarketMwh: Math.round(monthlyMarketMwh),
        sameControllerSharePct: Number((sameControllerShare * 100).toFixed(2)),
        mitigationActive,
        mitigationNote: waterRule.mitigationNote,
      },
      points96,
      hourly24: formattedHourly24,
      shadowBillAudit,
      dailyHistory7d,
      customers: formattedCustomers,
      proposals: structuredClone(proposals),
      sorSnapshot: snap,
      traces: structuredClone(traces),
    };
  }

  function createProposalInternal({
    waterPeriod,
    snap,
    waterRule,
    forecastMonthlyMwh,
    shortageMwh,
    estimatedPenaltyYuan,
    coverageRatio,
    trigger,
  }) {
    proposalSeq += 1;
    const id = `PROP-SC-${proposalSeq}`;
    // 目标补签至 82.5% 安全线，避免轻微负荷波动再次击穿
    const targetSafeMwh = Math.ceil(forecastMonthlyMwh * 0.825);
    const recommendedMwh = Math.max(2000, Math.ceil((targetSafeMwh - snap.totalContractMwh) / 500) * 500);
    const suggestedLimitPrice = Number(
      Math.min(waterRule.midLongCap, waterRule.centralizedAvgPrice + 3.5).toFixed(2)
    );
    const projectedCoveragePct = Number(
      (((snap.totalContractMwh + recommendedMwh) / Math.max(1, forecastMonthlyMwh)) * 100).toFixed(2)
    );
    const spreadVsSpot = Number((waterRule.baseSpotAvg - suggestedLimitPrice).toFixed(2));
    const expectedNetBenefitYuan = Math.round(estimatedPenaltyYuan + recommendedMwh * Math.max(0, spreadVsSpot * 0.35));

    const proposal = {
      id,
      waterPeriod,
      waterPeriodName: waterRule.name,
      createdAt: nowStr(),
      trigger,
      status: 'PENDING_HUMAN_APPROVAL',
      currentCoveragePct: Number((coverageRatio * 100).toFixed(2)),
      shortageMwh,
      recommendedMwh,
      suggestedLimitPrice,
      seasonalCap: waterRule.midLongCap,
      projectedCoveragePct,
      avoidedPenaltyYuan: estimatedPenaltyYuan,
      expectedNetBenefitYuan,
      rationale: [
        `【红线复算】当前签约率 ${(coverageRatio * 100).toFixed(2)}% < 80% 下限，缺口 ${shortageMwh.toLocaleString()} MWh，不补签将触发约 ¥${estimatedPenaltyYuan.toLocaleString()} 考核罚金。`,
        `【确定性求解】建议在月内连续开市挂牌补签 ${recommendedMwh.toLocaleString()} MWh（含 2.5% 安全缓冲），补签后签约率抬升至 ${projectedCoveragePct}%。`,
        `【限价护栏】推荐最高挂牌价 ¥${suggestedLimitPrice}/MWh（低于${waterRule.name}限价上限 ¥${waterRule.midLongCap}/MWh），兼顾成交概率与现货价差保护。`,
      ],
      decisionLog: null,
      sorContractId: null,
    };
    proposals.unshift(proposal);
    return proposal;
  }

  return {
    recordExternalTrace(from, to, event, level = 'INFO') {
      pushTrace(from, to, event, level);
    },

    getState() {
      return computeFullModel();
    },

    updateScenario(patch = {}) {
      if (patch.waterPeriod && SICHUAN_RULES.waterPeriods[patch.waterPeriod]) {
        scenario.waterPeriod = patch.waterPeriod;
      }
      if (patch.loadShockPct !== undefined) {
        scenario.loadShockPct = clamp(Number(patch.loadShockPct) || 0, -15, 20);
      }
      if (patch.inflowShockPct !== undefined) {
        scenario.inflowShockPct = clamp(Number(patch.inflowShockPct) || 0, -25, 25);
      }
      if (patch.priceVolatilityPct !== undefined) {
        scenario.priceVolatilityPct = clamp(Number(patch.priceVolatilityPct) || 0, -15, 25);
      }
      if (patch.wetSupplyDemandRatio !== undefined) {
        scenario.wetSupplyDemandRatio = clamp(Number(patch.wetSupplyDemandRatio) || 1.12, 0.92, 1.4);
      }

      const periodName = SICHUAN_RULES.waterPeriods[scenario.waterPeriod].name;
      pushTrace(
        'SoE（情景推演沙盘）',
        'SoI（96点预测与日清引擎）',
        `切换情景：${periodName}｜负荷扰动 ${scenario.loadShockPct >= 0 ? '+' : ''}${scenario.loadShockPct}%｜来水 ${
          scenario.inflowShockPct >= 0 ? '+' : ''
        }${scenario.inflowShockPct}%｜现货波动 ${scenario.priceVolatilityPct >= 0 ? '+' : ''}${scenario.priceVolatilityPct}%`,
        'INFO'
      );
      return computeFullModel();
    },

    generateProposal() {
      const state = computeFullModel();
      const p = createProposalInternal({
        waterPeriod: scenario.waterPeriod,
        snap: state.sorSnapshot,
        waterRule: state.waterRule,
        forecastMonthlyMwh: state.compliance.forecastMonthlyMwh,
        shortageMwh: state.compliance.shortageMwh,
        estimatedPenaltyYuan: state.compliance.estimatedPenaltyYuan,
        coverageRatio: state.kpis.coveragePct / 100,
        trigger: '交易员手动触发确定性求解器重算',
      });
      pushTrace(
        'SoI（确定性仓位求解器）',
        'SoE（人工签批台）',
        `生成补签草案 ${p.id}：建议月内补签 ${p.recommendedMwh.toLocaleString()} MWh @ ≤¥${p.suggestedLimitPrice}/MWh`,
        'WARN'
      );
      return { proposal: p, state: computeFullModel() };
    },

    reviewProposal({ proposalId, action, volumeMwh, limitPrice, operator, comment }) {
      const prop = proposals.find((p) => p.id === proposalId);
      if (!prop) throw new Error('未找到对应补签策略草案');
      if (prop.status !== 'PENDING_HUMAN_APPROVAL') {
        throw new Error('该策略草案已完成审批，不可重复提交');
      }

      const reviewer = (operator || '首席交易员 · 陈工').trim();

      if (action === 'REJECT') {
        prop.status = 'REJECTED';
        prop.decisionLog = {
          action: '驳回',
          operator: reviewer,
          comment: comment || '暂缓月内补签，继续观察次日负荷与来水趋势',
          decidedAt: nowStr(),
        };
        pushTrace(
          'SoE（人工签批台）',
          'SoI（合规审计引擎）',
          `${reviewer} 驳回草案 ${prop.id}（理由：${prop.decisionLog.comment}），全链路留痕`,
          'WARN'
        );
        return { proposal: prop, state: computeFullModel() };
      }

      const finalVol = Math.round(Number(volumeMwh) || prop.recommendedMwh);
      const finalPrice = Number(Number(limitPrice || prop.suggestedLimitPrice).toFixed(2));

      // 受控写回 SoR（自带硬合规护栏校验：限价、20% 同控份额）
      const sorOrder = sor.recordIntradaySupplementOrder({
        waterPeriod: prop.waterPeriod,
        volumeMwh: finalVol,
        limitPrice: finalPrice,
        operator: reviewer,
        proposalId: prop.id,
      });

      prop.status = 'APPROVED_AND_EXECUTED';
      prop.recommendedMwh = finalVol;
      prop.suggestedLimitPrice = finalPrice;
      prop.sorContractId = sorOrder.contractId;
      prop.decisionLog = {
        action: '签批并受控写回交易台账',
        operator: reviewer,
        comment: comment || '核验80%红线算式与限价区间无误，同意月内连续开市挂牌补签',
        decidedAt: nowStr(),
      };

      pushTrace(
        'SoI（受控写回通道）',
        'SoR（四川交易台账）',
        `${reviewer} 签批 ${prop.id} → 写入月内补签单 ${sorOrder.contractId}（${finalVol.toLocaleString()} MWh @ ¥${finalPrice}/MWh），红线实时重算`,
        'SUCCESS'
      );

      return { proposal: prop, sorOrder, state: computeFullModel() };
    },

    runShadowSettlementPreAudit({ operator }) {
      const state = computeFullModel();
      const batch = sor.recordShadowPreAudit({
        settleDate: scenario.settleDate,
        netMarginYuan: state.shadowBillAudit.dailyNetMarginAfterReserveYuan,
        note: `已核验96点日清四段账单（含准备金后净毛利 ¥${state.shadowBillAudit.dailyNetMarginAfterReserveYuan.toLocaleString()}）· 操作人：${
          operator || '结算合规岗'
        }`,
      });
      pushTrace(
        'SoI（影子日清引擎）',
        'SoR（集团财务共享预审队列）',
        `完成 ${scenario.settleDate} 影子日清重算并归档预审批次 ${batch.batchNo}，提前暴露偏差风险`,
        'SUCCESS'
      );
      return { batch, state: computeFullModel() };
    },

    queryAssistant({ question }) {
      const state = computeFullModel();
      const q = (question || '').trim();
      const c = state.compliance;
      const b = state.shadowBillAudit;
      const wr = state.waterRule;

      if (q.includes('80%') || q.includes('红线') || q.includes('考核') || q.includes('罚金')) {
        return {
          title: '80% 签约红线与考核罚金复算',
          summary:
            c.shortageMwh > 0
              ? `当前${wr.name}签约覆盖率为 ${state.kpis.coveragePct}%，低于 80% 红线，存在 ${c.shortageMwh.toLocaleString()} MWh 缺口。`
              : `当前${wr.name}签约覆盖率为 ${state.kpis.coveragePct}%，已满足 ≥80% 监管红线，考核风险解除。`,
          bullets: [
            `基数：预测全月代理用电量 ${c.forecastMonthlyMwh.toLocaleString()} MWh，80% 最低签约要求 ${c.minRequiredContractMwh.toLocaleString()} MWh，当前已签 ${c.totalContractMwh.toLocaleString()} MWh。`,
            `公式：${c.penaltyFormula}`,
            `同控红线：华能系在川合计签约占比 ${c.sameControllerSharePct}%（监管上限 20.00%），留有 ${(20 - c.sameControllerSharePct).toFixed(2)}% 安全余量。`,
          ],
        };
      }

      if (q.includes('毛利') || q.includes('日清') || q.includes('亏') || q.includes('收益')) {
        const worstCustomer = [...state.customers].sort((a, b2) => a.unitMarginYuanPerMwh - b2.unitMarginYuanPerMwh)[0];
        return {
          title: `今日（${b.settleDate}）影子日清毛利归因`,
          summary: `今日零售收入 ¥${b.dailyRetailRevenueYuan.toLocaleString()}，扣除中长期与现货成本后毛利 ¥${b.dailyGrossMarginYuan.toLocaleString()}；计提日均考核准备金 ¥${b.dailyPenaltyReserveYuan.toLocaleString()} 后，净毛利 ¥${b.dailyNetMarginAfterReserveYuan.toLocaleString()}（度电 ${b.unitNetMarginYuanPerMwh} 元/MWh）。`,
          bullets: [
            `现货敞口：今日净偏差 ${b.dailyDeviationMwh >= 0 ? '+' : ''}${b.dailyDeviationMwh} MWh，现货偏差结算 ${b.dailySpotCostYuan >= 0 ? '支出' : '收益'} ¥${Math.abs(b.dailySpotCostYuan).toLocaleString()}。`,
            `毛利拖累项：${worstCustomer.name}（${worstCustomer.industry}）度电毛利最低（${worstCustomer.unitMarginYuanPerMwh} 元/MWh，偏差率 ${worstCustomer.deviationPct}%）。`,
            `敏感性：${b.sensitivityNote}`,
          ],
        };
      }

      if (q.includes('水期') || q.includes('限价') || q.includes('市场力')) {
        return {
          title: '四川丰/平/枯三段水期限价与市场力缓解规则',
          summary: `当前处于${wr.name}，中长期限价上限 ¥${wr.midLongCap}/MWh，现货统一限价 0–800 元/MWh；市场力缓解当前状态：${
            state.mitigationActive ? '已激活' : '未触发'
          }。`,
          bullets: [
            '三水期上限：丰水期（6–10月）0–211.43｜平水期（5/11月）0–333.84｜枯水期（1–4/12月）0–415.63 元/MWh。',
            `当前说明：${wr.mitigationNote}`,
            '高耗能用户中长期电价不设上限，零售套餐实行“联动+浮动（2–20元/MWh）”24时段日清月结。',
          ],
        };
      }

      return {
        title: 'AI 第一阶段运行态势实时摘要',
        summary: `当前水期为${wr.name}，风险等级【${state.kpis.riskLabel}】，96 点负荷预测误差 MAPE 为 ${state.kpis.loadMapePct}%（P10–P90 区间命中率 ${state.kpis.p90CoveragePct}%）。`,
        bullets: [
          `签约覆盖率：${state.kpis.coveragePct}%（下限 80%），预计月度考核罚金 ¥${c.estimatedPenaltyYuan.toLocaleString()}。`,
          `今日影子日清净毛利：¥${b.dailyNetMarginAfterReserveYuan.toLocaleString()}（均价 ${b.unitNetMarginYuanPerMwh} 元/MWh）。`,
          `待人工签批策略：${state.kpis.pendingProposals} 条（严守 Human-in-the-Loop，不自动下单）。`,
        ],
      };
    },
  };
}
