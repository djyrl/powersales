function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function round1(v) {
  return Number(Number(v || 0).toFixed(1));
}

function round2(v) {
  return Number(Number(v || 0).toFixed(2));
}

function normalizeHourly(hourly24) {
  return hourly24.map((h) => ({
    ...h,
    spotPrice: Number(h.avgSpotPrice ?? h.spotPrice ?? 0),
  }));
}

export function createP3Synergy({ sor, p1Engine }) {
  let vppConfig = {
    selectedBusCode: 'ALL',
    triggerPriceYuan: null, // null 表示随水期自动标定
    customerSharePct: 55,
    enableValleyFill: true,
  };

  let storageConfig = {
    stationId: 'ESS-SC-01',
    mode: 'hedging', // hedging | arbitrage | longevity
    minSpreadYuan: 55,
  };

  let greenConfig = {
    assetId: 'GRN-SC-01',
    targetGreenRatioPct: 80,
    withStorageFirming: true,
  };

  // ==================== 模块 1：按 220kV 母线拆分的 VPP 聚合优化 ====================
  function computeVpp(p1State, override = null) {
    if (override) {
      vppConfig = {
        ...vppConfig,
        ...override,
        customerSharePct: clamp(Number(override.customerSharePct ?? vppConfig.customerSharePct), 30, 75),
        enableValleyFill:
          override.enableValleyFill !== undefined ? Boolean(override.enableValleyFill) : vppConfig.enableValleyFill,
      };
      if (override.triggerPriceYuan === '' || override.triggerPriceYuan === null) {
        vppConfig.triggerPriceYuan = null;
      } else if (override.triggerPriceYuan !== undefined) {
        vppConfig.triggerPriceYuan = clamp(Number(override.triggerPriceYuan), 60, 780);
      }
    }

    const snap = sor.getSnapshot(p1State.scenario.waterPeriod);
    const registry = snap.vppBusRegistry;
    const hourlyPrices = normalizeHourly(p1State.hourly24);

    const sortedPrices = [...hourlyPrices].map((h) => h.spotPrice).sort((a, b) => a - b);
    const autoTrigger = round1(sortedPrices[Math.floor(sortedPrices.length * 0.72)]);
    const activeTriggerPrice = vppConfig.triggerPriceYuan ?? autoTrigger;
    const valleyCutoff = sortedPrices[4]; // 全日最低 5 个谷段时段
    const avgSpot = hourlyPrices.reduce((s, h) => s + h.spotPrice, 0) / 24;
    const shareRatio = vppConfig.customerSharePct / 100;

    // 24 时段母线级响应累加器
    const aggHourly = hourlyPrices.map((h) => ({
      hour: h.hour,
      label: h.label,
      spotPrice: h.spotPrice,
      shaveMw: 0,
      fillMw: 0,
      netResponseMw: 0,
      retailDeviationMwh: h.deviationMwh,
    }));

    const buses = registry.map((bus, idx) => {
      const nodalFactor = p1State.scenario.waterPeriod === 'dry' ? 1.0 : p1State.scenario.waterPeriod === 'flat' ? 0.75 : 0.45;
      const effectiveMaxShave = bus.maxRegulatedMw * (bus.complianceRatePct / 100);
      const effectiveMaxFill = bus.maxFillMw * 0.75;

      // 找出该母线触发削峰的时段（最多连续/累计 5 个最高价小时，符合工业负荷可持续响应约束）
      const peakCandidates = hourlyPrices
        .map((h) => ({
          hour: h.hour,
          nodalPrice: h.spotPrice + bus.nodalPremiumYuanPerMwh * nodalFactor * (h.hour >= 17 && h.hour <= 21 ? 1.25 : 0.8),
        }))
        .filter((x) => x.nodalPrice >= activeTriggerPrice)
        .sort((a, b) => b.nodalPrice - a.nodalPrice)
        .slice(0, 5);
      const peakHourSet = new Set(peakCandidates.map((x) => x.hour));

      let peakShaveMwh = 0;
      let valleyFillMwh = 0;
      let maxHourShave = 0;
      let spotAvoidYuan = 0;
      let subsidyYuan = 0;
      const busHourly = [];

      for (let h = 0; h < 24; h += 1) {
        const spotPx = hourlyPrices[h].spotPrice;
        const nodalPx = spotPx + bus.nodalPremiumYuanPerMwh * nodalFactor * (h >= 17 && h <= 21 ? 1.25 : 0.8);
        let shaveMw = 0;
        let fillMw = 0;

        if (peakHourSet.has(h)) {
          const intensity = clamp(0.68 + ((nodalPx - activeTriggerPrice) / Math.max(activeTriggerPrice, 120)) * 0.9, 0.65, 1.0);
          shaveMw = round1(Math.min(bus.maxRegulatedMw, effectiveMaxShave * intensity));
          maxHourShave = Math.max(maxHourShave, shaveMw);
          peakShaveMwh += shaveMw;
          // 削峰收益 = 避开高价现货与均价之差 + 需求响应/辅助服务补贴
          spotAvoidYuan += shaveMw * Math.max(15, nodalPx - avgSpot * 0.92);
          subsidyYuan += shaveMw * bus.subsidyYuanPerMwh * (p1State.scenario.waterPeriod === 'wet' ? 0.55 : 0.85);
        } else if (vppConfig.enableValleyFill && spotPx <= valleyCutoff) {
          fillMw = round1(effectiveMaxFill * (0.8 + ((idx % 3) * 0.08)));
          valleyFillMwh += fillMw;
          // 填谷收益 = 低谷与均价套利空间
          spotAvoidYuan += fillMw * Math.max(10, avgSpot * 0.9 - spotPx);
        }

        busHourly.push({
          hour: h,
          label: hourlyPrices[h].label,
          spotPrice: spotPx,
          nodalPrice: round1(nodalPx),
          shaveMw,
          fillMw,
          netResponseMw: round1(shaveMw - fillMw),
        });

        if (vppConfig.selectedBusCode === 'ALL' || vppConfig.selectedBusCode === bus.busCode) {
          aggHourly[h].shaveMw = round1(aggHourly[h].shaveMw + shaveMw);
          aggHourly[h].fillMw = round1(aggHourly[h].fillMw + fillMw);
          aggHourly[h].netResponseMw = round1(aggHourly[h].shaveMw - aggHourly[h].fillMw);
        }
      }

      const grossRevenueYuan = Math.round(spotAvoidYuan + subsidyYuan);
      const customerShareYuan = Math.round(grossRevenueYuan * shareRatio);
      const huanengNetProfitYuan = grossRevenueYuan - customerShareYuan;
      const bidPriceYuanPerMwh = round1(clamp(activeTriggerPrice + bus.nodalPremiumYuanPerMwh * 0.35, 20, 790));

      return {
        busCode: bus.busCode,
        busName: bus.busName,
        region: bus.region,
        customerName: bus.customerName,
        resourceMix: bus.resourceMix,
        maxRegulatedMw: bus.maxRegulatedMw,
        maxFillMw: bus.maxFillMw,
        rampMinutes: bus.rampMinutes,
        complianceRatePct: bus.complianceRatePct,
        nodalPremiumYuanPerMwh: bus.nodalPremiumYuanPerMwh,
        declaredMw: round1(maxHourShave),
        peakShaveMwh: round1(peakShaveMwh),
        valleyFillMwh: round1(valleyFillMwh),
        responseMwh: round1(peakShaveMwh + valleyFillMwh),
        bidPriceYuanPerMwh,
        grossRevenueYuan,
        customerShareYuan,
        netProfitYuan: huanengNetProfitYuan,
        hourly: busHourly,
      };
    });

    const totalRegisteredMw = registry.reduce((s, b) => s + b.maxRegulatedMw, 0);
    const totalDeclaredMw = round1(buses.reduce((s, b) => s + b.declaredMw, 0));
    const totalPeakShaveMwh = round1(buses.reduce((s, b) => s + b.peakShaveMwh, 0));
    const totalValleyFillMwh = round1(buses.reduce((s, b) => s + b.valleyFillMwh, 0));
    const totalGrossYuan = buses.reduce((s, b) => s + b.grossRevenueYuan, 0);
    const totalCustomerShareYuan = buses.reduce((s, b) => s + b.customerShareYuan, 0);
    const totalNetProfitYuan = buses.reduce((s, b) => s + b.netProfitYuan, 0);

    const formulaAudit =
      `6 座 220kV 母线独立拆包申报（严禁跨母线混报）：触发价 ¥${activeTriggerPrice}/MWh → ` +
      `总削峰 ${totalPeakShaveMwh} MWh + 填谷 ${totalValleyFillMwh} MWh → 毛收益 ¥${totalGrossYuan.toLocaleString()} ` +
      `− 客户分润(${vppConfig.customerSharePct}%) ¥${totalCustomerShareYuan.toLocaleString()} = 华能日净增收 ¥${totalNetProfitYuan.toLocaleString()}。`;

    return {
      config: { ...vppConfig },
      activeTriggerPrice,
      autoTriggerPrice: autoTrigger,
      buses,
      hourly24: aggHourly,
      summary: {
        busCount: buses.length,
        totalRegisteredMw,
        totalDeclaredMw,
        totalPeakShaveMwh,
        totalValleyFillMwh,
        totalResponseMwh: round1(totalPeakShaveMwh + totalValleyFillMwh),
        totalGrossYuan,
        totalCustomerShareYuan,
        totalNetProfitYuan,
        annualizedWan: round1((totalNetProfitYuan * 260) / 10000),
      },
      formulaAudit,
      submissions: snap.vppBidSubmissions,
    };
  }

  // ==================== 模块 2：独立储能 24 时段充放电与偏差对冲求解器 ====================
  function computeStorage(p1State, override = null) {
    if (override) {
      storageConfig = {
        ...storageConfig,
        ...override,
        minSpreadYuan: clamp(Number(override.minSpreadYuan ?? storageConfig.minSpreadYuan), 15, 220),
      };
    }

    const snap = sor.getSnapshot(p1State.scenario.waterPeriod);
    const stations = snap.storageStations;
    const station = stations.find((s) => s.stationId === storageConfig.stationId) || stations[0];
    const mode = storageConfig.mode || 'hedging';
    const hourlyPrices = normalizeHourly(p1State.hourly24);

    const minSocMwh = station.capacityMwh * (station.socMinPct / 100);
    const maxSocMwh = station.capacityMwh * (station.socMaxPct / 100);
    const usableMwh = maxSocMwh - minSocMwh;
    const sqrtEff = Math.sqrt(station.roundTripEff);

    // 根据运行模式确定循环预算与价格排序口径
    const modeLabels = {
      hedging: '零售偏差对冲协同',
      arbitrage: '现货峰谷套利优先',
      longevity: '保守延寿（≤1.1循环/日）',
    };
    const cycleLimit = mode === 'longevity' ? 1.1 : Math.min(station.maxDailyCycles, 1.85);
    const powerScale = mode === 'longevity' ? 0.72 : 0.94;

    // 划分两个自然充放窗口：窗口1（00–11时：夜谷充→早峰放），窗口2（12–23时：午谷充→晚峰放）
    const scoreHour = (hObj, isDischarge) => {
      const retailShortBonus =
        mode === 'hedging' && isDischarge && hObj.deviationMwh > 0 ? Math.min(48, hObj.deviationMwh * 0.45) : 0;
      return hObj.spotPrice + retailShortBonus;
    };

    const actions = new Array(24).fill(0); // <0 充电 MW，>0 放电 MW
    const windows = [
      { start: 0, end: 11, chargeStart: 0, chargeEnd: 6, disStart: 7, disEnd: 11, weight: 0.45 },
      { start: 12, end: 23, chargeStart: 12, chargeEnd: 16, disStart: 17, disEnd: 23, weight: 0.55 },
    ];

    let socMwh = station.capacityMwh * (station.initSocPct / 100);
    let totalChargeMwh = 0;
    let totalDischargeMwh = 0;

    for (const win of windows) {
      const chPool = hourlyPrices
        .slice(win.chargeStart, win.chargeEnd + 1)
        .sort((a, b) => a.spotPrice - b.spotPrice);
      const disPool = hourlyPrices
        .slice(win.disStart, win.disEnd + 1)
        .sort((a, b) => scoreHour(b, true) - scoreHour(a, true));

      const bestChPx = chPool[0]?.spotPrice ?? 0;
      const bestDisScore = disPool[0] ? scoreHour(disPool[0], true) : 0;
      // 只有当等效峰谷价差超过最小阈值（含效率损耗）才触发该轮充放
      const effectiveSpread = bestDisScore * station.roundTripEff - bestChPx;
      const minThreshold = mode === 'longevity' ? storageConfig.minSpreadYuan + 25 : storageConfig.minSpreadYuan;

      if (effectiveSpread < minThreshold) continue;

      const remainingCycleEnergy = Math.max(0, cycleLimit * station.capacityMwh - totalDischargeMwh);
      const targetCycleMwh = Math.min(usableMwh * (mode === 'longevity' ? 0.78 : 0.96), remainingCycleEnergy);
      if (targetCycleMwh <= 5) continue;

      // 在该窗口先按最低价时段充电
      let needChargeGridMwh = targetCycleMwh / station.roundTripEff;
      const plannedCh = new Map();
      for (const hObj of chPool.slice(0, 3)) {
        if (needChargeGridMwh <= 1) break;
        const maxGridBySoc = (maxSocMwh - socMwh) / sqrtEff;
        const mw = round1(Math.min(station.ratedPowerMw * powerScale, needChargeGridMwh, Math.max(0, maxGridBySoc)));
        if (mw >= 2) {
          plannedCh.set(hObj.hour, -mw);
          socMwh += mw * sqrtEff;
          needChargeGridMwh -= mw;
        }
      }

      // 再按最高价（+零售缺口权重）时段放电
      let availDisGridMwh = Math.max(0, (socMwh - minSocMwh) * sqrtEff);
      const plannedDis = new Map();
      for (const hObj of disPool.slice(0, 3)) {
        if (availDisGridMwh <= 1) break;
        const disAllowedByCycle = Math.max(0, cycleLimit * station.capacityMwh - totalDischargeMwh);
        const mw = round1(Math.min(station.ratedPowerMw * powerScale, availDisGridMwh, disAllowedByCycle));
        if (mw >= 2) {
          plannedDis.set(hObj.hour, mw);
          socMwh -= mw / sqrtEff;
          availDisGridMwh -= mw;
          totalDischargeMwh += mw;
        }
      }

      for (const [h, p] of plannedCh.entries()) actions[h] = p;
      for (const [h, p] of plannedDis.entries()) actions[h] = p;
    }

    // 按时间顺序回放精确 SOC 轨迹与每小时收益
    let curSocMwh = station.capacityMwh * (station.initSocPct / 100);
    totalChargeMwh = 0;
    totalDischargeMwh = 0;
    let chargeCostYuan = 0;
    let dischargeRevYuan = 0;
    let retailHedgeSavingYuan = 0;

    const hourly24 = hourlyPrices.map((hObj, h) => {
      let p = actions[h];
      if (p < 0) {
        const maxCh = Math.max(0, (maxSocMwh - curSocMwh) / sqrtEff);
        p = -round1(Math.min(-p, maxCh, station.ratedPowerMw));
        curSocMwh += -p * sqrtEff;
        totalChargeMwh += -p;
        chargeCostYuan += -p * hObj.spotPrice;
      } else if (p > 0) {
        const maxDis = Math.max(0, (curSocMwh - minSocMwh) * sqrtEff);
        p = round1(Math.min(p, maxDis, station.ratedPowerMw));
        curSocMwh -= p / sqrtEff;
        totalDischargeMwh += p;
        dischargeRevYuan += p * hObj.spotPrice;
        // 若该时段售电侧处于现货正偏差（缺电高价买现货），独立储能放电构成天然财务对冲
        if (hObj.deviationMwh > 0) {
          const hedgedMwh = Math.min(p, hObj.deviationMwh);
          const avgContract = p1State.sorSnapshot.weightedContractPrice;
          retailHedgeSavingYuan += hedgedMwh * Math.max(0, hObj.spotPrice - avgContract) * 0.35;
        }
      }

      const socPct = round1(clamp((curSocMwh / station.capacityMwh) * 100, station.socMinPct, station.socMaxPct));
      const cashflowYuan = Math.round(p * hObj.spotPrice);
      return {
        hour: h,
        label: hObj.label,
        spotPrice: hObj.spotPrice,
        bidPrice: round1(clamp(p < 0 ? hObj.spotPrice + 12 : p > 0 ? Math.max(10, hObj.spotPrice - 15) : hObj.spotPrice, 0, 800)),
        powerMw: p,
        socPct,
        cashflowYuan,
        retailDeviationMwh: hObj.deviationMwh,
      };
    });

    const dailyCycles = round2(totalDischargeMwh / station.capacityMwh);
    const grossArbitrageYuan = Math.round(dischargeRevYuan - chargeCostYuan);
    const degradationCostYuan = Math.round(totalDischargeMwh * station.degradationYuanPerMwh);
    const hedgeBonus = mode === 'hedging' ? Math.round(retailHedgeSavingYuan) : Math.round(retailHedgeSavingYuan * 0.4);
    const netProfitYuan = grossArbitrageYuan - degradationCostYuan + hedgeBonus;
    const avgChargePrice = totalChargeMwh > 0 ? round1(chargeCostYuan / totalChargeMwh) : 0;
    const avgDischargePrice = totalDischargeMwh > 0 ? round1(dischargeRevYuan / totalDischargeMwh) : 0;

    const formulaAudit =
      `${station.name}（${modeLabels[mode]}）：谷段充电 ${round1(totalChargeMwh)} MWh（均价 ¥${avgChargePrice}）→ ` +
      `峰段放电 ${round1(totalDischargeMwh)} MWh（均价 ¥${avgDischargePrice}，往返效率 ${Math.round(station.roundTripEff * 100)}%，等效循环 ${dailyCycles} 次）` +
      ` → 价差毛利 ¥${grossArbitrageYuan.toLocaleString()} − 寿命折旧 ¥${degradationCostYuan.toLocaleString()} + 零售偏差对冲 ¥${hedgeBonus.toLocaleString()} = 日净收益 ¥${netProfitYuan.toLocaleString()}。`;

    return {
      config: { ...storageConfig },
      modeLabel: modeLabels[mode],
      stations,
      activeStation: station,
      hourly24,
      summary: {
        chargeMwh: round1(totalChargeMwh),
        dischargeMwh: round1(totalDischargeMwh),
        dailyCycles,
        avgChargePrice,
        avgDischargePrice,
        effectiveSpreadYuan: round1(avgDischargePrice - avgChargePrice),
        grossArbitrageYuan,
        degradationCostYuan,
        retailHedgeSavingYuan: hedgeBonus,
        netProfitYuan,
        annualizedWan: round1((netProfitYuan * 320) / 10000),
      },
      formulaAudit,
      schedules: snap.storageSchedules,
    };
  }

  // ==================== 模块 3：绿电直连“发-荷-储”曲线匹配与绿证申报优化 ====================
  function computeGreenDirect(p1State, override = null) {
    if (override) {
      greenConfig = {
        ...greenConfig,
        ...override,
        targetGreenRatioPct: clamp(Number(override.targetGreenRatioPct ?? greenConfig.targetGreenRatioPct), 30, 100),
        withStorageFirming:
          override.withStorageFirming !== undefined ? Boolean(override.withStorageFirming) : greenConfig.withStorageFirming,
      };
    }

    const snap = sor.getSnapshot(p1State.scenario.waterPeriod);
    const assets = snap.greenDirectAssets;
    const asset = assets.find((a) => a.assetId === greenConfig.assetId) || assets[0];
    const linkedEss = snap.storageStations.find((s) => s.stationId === asset.linkedStorageId) || snap.storageStations[0];
    const hydroScale = p1State.waterRule.hydroFactor * (1 + (p1State.scenario.inflowShockPct || 0) / 100);
    const loadScale = 1 + (p1State.scenario.loadShockPct || 0) / 100;
    const targetRatio = greenConfig.targetGreenRatioPct / 100;

    // 预生成 24 时段电源出力与客户负荷形状
    const baseHourLoad = (asset.baseDailyLoadMwh / 24) * loadScale;
    const rawHours = [];
    for (let h = 0; h < 24; h += 1) {
      // 水电：按来水因子缩放，具备轻微晚峰调峰能力
      const hydroShape = 0.78 + 0.16 * Math.sin(((h - 7) / 24) * Math.PI * 2) + (h >= 18 && h <= 21 ? 0.14 : 0);
      const hydroMw = round1(Math.min(asset.hydroRatedMw, asset.hydroRatedMw * clamp(hydroScale, 0.35, 1.05) * hydroShape));

      // 凉山风电：四川典型夜间与傍晚出力高、午间偏低
      const windShape = 0.48 + 0.28 * Math.cos(((h - 2) / 24) * Math.PI * 2) + 0.08 * Math.sin((h / 6) * Math.PI);
      const windMw = round1(asset.windRatedMw * clamp(windShape, 0.18, 0.92));

      // 攀西光伏：07:00–18:00 钟形出力，13:00 达峰
      const solarAngle = h >= 7 && h <= 18 ? Math.sin(((h - 7) / 11) * Math.PI) : 0;
      const solarMw = round1(asset.solarRatedMw * Math.pow(Math.max(0, solarAngle), 1.35) * 0.88);

      // 客户 24 时段负荷（数据中心/先进制造/锂电基荷 + 轻微峰谷）
      const loadFactor =
        asset.assetId === 'GRN-SC-01'
          ? 0.94 + 0.1 * Math.sin(((h - 8) / 24) * Math.PI * 2)
          : 0.86 + 0.18 * Math.sin(((h - 9) / 24) * Math.PI * 2) + (h >= 18 && h <= 21 ? 0.1 : 0);
      const loadMw = round1(baseHourLoad * loadFactor);
      const targetGreenMw = round1(Math.min(asset.lineCapMw, loadMw * targetRatio));
      const totalGenMw = round1(hydroMw + windMw + solarMw);

      rawHours.push({
        hour: h,
        label: `${String(h).padStart(2, '0')}:00`,
        hydroMw,
        windMw,
        solarMw,
        totalGenMw,
        loadMw,
        targetGreenMw,
        spotPrice: Number(p1State.hourly24[h].avgSpotPrice ?? p1State.hourly24[h].spotPrice ?? 0),
      });
    }

    // 独立储能协同绿电时空平移（吸收午间弃水/弃光余量 → 晚峰补足绿电缺口）
    const firmingCapMwh = linkedEss.capacityMwh * 0.45;
    const firmingPowerMw = linkedEss.ratedPowerMw * 0.45;
    let greenBufferMwh = firmingCapMwh * 0.25;
    const eff = linkedEss.roundTripEff;

    let totalLoadMwh = 0;
    let totalTargetGreenMwh = 0;
    let rawDirectMwh = 0;
    let finalDirectMwh = 0;
    let rawCurtailedMwh = 0;
    let finalCurtailedMwh = 0;
    let storageAbsorbTotal = 0;
    let storageReleaseTotal = 0;

    const hourly24 = rawHours.map((r) => {
      const rawMatched = Math.min(r.totalGenMw, r.targetGreenMw, asset.lineCapMw);
      const surplus = Math.max(0, r.totalGenMw - rawMatched);
      const deficit = Math.max(0, r.targetGreenMw - rawMatched);

      let storageAbsorbMw = 0;
      let storageReleaseMw = 0;

      if (greenConfig.withStorageFirming) {
        if (surplus > 0.5 && greenBufferMwh < firmingCapMwh) {
          storageAbsorbMw = round1(Math.min(surplus, firmingPowerMw, firmingCapMwh - greenBufferMwh));
          greenBufferMwh += storageAbsorbMw;
          storageAbsorbTotal += storageAbsorbMw;
        } else if (deficit > 0.5 && greenBufferMwh > 1) {
          const maxOut = Math.min(deficit, firmingPowerMw, asset.lineCapMw - rawMatched, greenBufferMwh * eff);
          storageReleaseMw = round1(Math.max(0, maxOut));
          greenBufferMwh -= storageReleaseMw / eff;
          storageReleaseTotal += storageReleaseMw;
        }
      }

      const declaredDirectMw = round1(Math.min(asset.lineCapMw, rawMatched + storageReleaseMw));
      const curtailedMw = round1(Math.max(0, surplus - storageAbsorbMw));
      const gridSupplementMw = round1(Math.max(0, r.loadMw - declaredDirectMw));

      totalLoadMwh += r.loadMw;
      totalTargetGreenMwh += r.targetGreenMw;
      rawDirectMwh += rawMatched;
      finalDirectMwh += declaredDirectMw;
      rawCurtailedMwh += surplus;
      finalCurtailedMwh += curtailedMw;

      return {
        ...r,
        rawMatchedMw: round1(rawMatched),
        storageAbsorbMw,
        storageReleaseMw,
        declaredDirectMw,
        curtailedMw,
        gridSupplementMw,
      };
    });

    const rawMatchRatePct = round1(totalTargetGreenMwh > 0 ? (rawDirectMwh / totalTargetGreenMwh) * 100 : 0);
    const matchRatePct = round1(totalTargetGreenMwh > 0 ? (finalDirectMwh / totalTargetGreenMwh) * 100 : 0);
    const matchLiftPct = round1(matchRatePct - rawMatchRatePct);
    const curtailedSavedMwh = round1(Math.max(0, rawCurtailedMwh - finalCurtailedMwh));
    const gecCount = Math.round(finalDirectMwh); // 1 张绿证 = 1000 kWh = 1 MWh
    const co2ReducedTon = round1(finalDirectMwh * asset.co2FactorTonPerMwh);

    const greenContractPrice = round2(
      Math.min(p1State.waterRule.midLongCap + 18, p1State.sorSnapshot.weightedContractPrice + asset.greenPremiumYuanPerMwh)
    );
    const greenPremiumRevYuan = Math.round(finalDirectMwh * asset.greenPremiumYuanPerMwh);
    const gecRevYuan = Math.round(gecCount * asset.gecValueYuanPerCert);
    const firmingCostYuan = greenConfig.withStorageFirming ? Math.round(storageReleaseTotal * 26) : 0;
    const netValueYuan = greenPremiumRevYuan + gecRevYuan - firmingCostYuan;

    const formulaAudit =
      `${asset.customerName}（目标绿电 ${greenConfig.targetGreenRatioPct}%，${greenConfig.withStorageFirming ? '已启用储能绿电平移' : '未启用储能协同'}）：` +
      `直连绿电 ${round1(finalDirectMwh)} MWh，时空匹配率 ${rawMatchRatePct}% → ${matchRatePct}%（+${matchLiftPct}pt），` +
      `减少弃水弃光 ${curtailedSavedMwh} MWh，可核发绿证 ${gecCount} 张；日创效 = 绿电溢价 ¥${greenPremiumRevYuan.toLocaleString()} + 绿证价值 ¥${gecRevYuan.toLocaleString()} − 储能平抑成本 ¥${firmingCostYuan.toLocaleString()} = ¥${netValueYuan.toLocaleString()}。`;

    return {
      config: { ...greenConfig },
      assets,
      activeAsset: asset,
      linkedStorageName: linkedEss.name,
      hourly24,
      summary: {
        totalLoadMwh: round1(totalLoadMwh),
        totalTargetGreenMwh: round1(totalTargetGreenMwh),
        directGreenMwh: round1(finalDirectMwh),
        rawMatchRatePct,
        matchRatePct,
        matchLiftPct,
        curtailedMwh: round1(finalCurtailedMwh),
        curtailedSavedMwh,
        storageAbsorbMwh: round1(storageAbsorbTotal),
        storageReleaseMwh: round1(storageReleaseTotal),
        gecCount,
        co2ReducedTon,
        greenContractPrice,
        greenPremiumRevYuan,
        gecRevYuan,
        firmingCostYuan,
        netValueYuan,
        annualizedWan: round1((netValueYuan * 330) / 10000),
      },
      formulaAudit,
      bids: snap.greenDirectBids,
    };
  }

  return {
    getP3State(p1State) {
      const vpp = computeVpp(p1State);
      const storage = computeStorage(p1State);
      const greenDirect = computeGreenDirect(p1State);

      const dailyTotalSynergyYuan =
        vpp.summary.totalNetProfitYuan + storage.summary.netProfitYuan + greenDirect.summary.netValueYuan;
      const annualizedTotalWan = round1(
        vpp.summary.annualizedWan + storage.summary.annualizedWan + greenDirect.summary.annualizedWan
      );

      return {
        synergyOverview: {
          dailyTotalSynergyYuan,
          annualizedTotalWan,
          flexibleResourceMw: round1(vpp.summary.totalRegisteredMw + storage.activeStation.ratedPowerMw),
          greenMatchRatePct: greenDirect.summary.matchRatePct,
          dailyCo2ReducedTon: greenDirect.summary.co2ReducedTon,
          loopNodes: [
            {
              stage: '发（华能在川清洁电源）',
              metric: `${greenDirect.activeAsset.hydroRatedMw + greenDirect.activeAsset.windRatedMw + greenDirect.activeAsset.solarRatedMw} MW`,
              desc: '水风光多能互补 · 实时跟随水期与来水扰动',
            },
            {
              stage: '售（AI 精算与仓位运筹）',
              metric: `${p1State.compliance.coverageRatioPct}% 签约`,
              desc: '严守80%红线 · 零售2–20元护栏 · 影子日清',
            },
            {
              stage: '储（独立储能双模调度）',
              metric: `${storage.activeStation.ratedPowerMw}MW/${storage.activeStation.capacityMwh}MWh`,
              desc: `日净收益 ¥${storage.summary.netProfitYuan.toLocaleString()} · 对冲晚峰缺口+平移绿电`,
            },
            {
              stage: '荷（220kV 母线级 VPP + 绿电大户）',
              metric: `6 座母线 / ${vpp.summary.totalDeclaredMw} MW`,
              desc: `日增收 ¥${vpp.summary.totalNetProfitYuan.toLocaleString()} · 绿电匹配 ${greenDirect.summary.matchRatePct}%`,
            },
          ],
        },
        vpp,
        storage,
        greenDirect,
      };
    },

    optimizeVpp(override) {
      const p1State = p1Engine.getState();
      return computeVpp(p1State, override);
    },

    submitVppBids({ busBids, operator, comment }) {
      const p1State = p1Engine.getState();
      const currentVpp = computeVpp(p1State);
      const bidsToSubmit =
        Array.isArray(busBids) && busBids.length > 0
          ? busBids
          : currentVpp.buses
              .filter((b) => b.declaredMw > 0)
              .map((b) => ({
                busCode: b.busCode,
                declaredMw: b.declaredMw,
                responseMwh: b.responseMwh,
                bidPriceYuanPerMwh: b.bidPriceYuanPerMwh,
                netProfitYuan: b.netProfitYuan,
              }));

      const receipt = sor.recordVppBusBids({
        waterPeriod: p1State.scenario.waterPeriod,
        busBids: bidsToSubmit,
        operator: operator || 'VPP调度官 · 赵工',
        comment,
      });

      p1Engine.recordExternalTrace(
        'SoE（P3母线级VPP签批）',
        'SoR（四川电力交易中心）',
        `${receipt.operator} 签批按220kV母线拆分申报 ${receipt.bidNo}（${receipt.busCount}座母线 · 削峰 ${receipt.totalShaveMw} MW · 预计净增收 ¥${receipt.estNetProfitYuan.toLocaleString()}）`,
        'SUCCESS'
      );
      return { receipt };
    },

    optimizeStorage(override) {
      const p1State = p1Engine.getState();
      return computeStorage(p1State, override);
    },

    submitStorageSchedule({ stationId, mode, hourly24, summary, operator, comment }) {
      const p1State = p1Engine.getState();
      const currentEss = computeStorage(p1State, {
        ...(stationId ? { stationId } : {}),
        ...(mode ? { mode } : {}),
      });
      const receipt = sor.recordStorageSchedule({
        stationId: stationId || currentEss.activeStation.stationId,
        waterPeriod: p1State.scenario.waterPeriod,
        mode: currentEss.modeLabel,
        hourly24: hourly24 || currentEss.hourly24,
        summary: summary || currentEss.summary,
        operator: operator || '储能交易官 · 周工',
        comment,
      });

      p1Engine.recordExternalTrace(
        'SoE（P3独立储能签批）',
        'SoR（AGC/现货申报队列）',
        `${receipt.operator} 签批独立储能日前计划 ${receipt.scheduleNo}（${receipt.stationName} · 循环 ${receipt.dailyCycles} 次 · 预计日净收益 ¥${receipt.estNetProfitYuan.toLocaleString()}）`,
        'SUCCESS'
      );
      return { receipt };
    },

    optimizeGreenDirect(override) {
      const p1State = p1Engine.getState();
      return computeGreenDirect(p1State, override);
    },

    submitGreenDirectBid({ assetId, targetGreenRatioPct, withStorageFirming, hourly24, summary, operator, comment }) {
      const p1State = p1Engine.getState();
      const currentGreen = computeGreenDirect(p1State, {
        ...(assetId ? { assetId } : {}),
        ...(targetGreenRatioPct !== undefined ? { targetGreenRatioPct } : {}),
        ...(withStorageFirming !== undefined ? { withStorageFirming } : {}),
      });

      const receipt = sor.recordGreenDirectBid({
        assetId: assetId || currentGreen.activeAsset.assetId,
        waterPeriod: p1State.scenario.waterPeriod,
        targetGreenRatioPct: targetGreenRatioPct ?? currentGreen.config.targetGreenRatioPct,
        hourly24: hourly24 || currentGreen.hourly24,
        summary: summary || currentGreen.summary,
        operator: operator || '绿电经理 · 孙工',
        comment,
      });

      p1Engine.recordExternalTrace(
        'SoE（P3绿电直连签批）',
        'SoR（四川绿电交易平台）',
        `${receipt.operator} 签批绿电直连96点曲线 ${receipt.bidNo}（${receipt.customerName} · 匹配率 ${receipt.matchRatePct}% · 绿证 ${receipt.gecCount} 张）`,
        'SUCCESS'
      );
      return { receipt };
    },
  };
}
