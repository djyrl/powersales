export const SICHUAN_RULES = {
  marketYear: '2026–2027（四川电力市场规则）',
  annualMarketScaleMwh: 250_000_000, // 2500 亿 kWh
  spotCapYuanPerMwh: 800,
  spotFloorYuanPerMwh: 0,
  monthlyContractFloorRatio: 0.80,
  shortagePenaltyFactor: 0.60,
  sameControllerCapRatio: 0.20,
  retailFloatMin: 2,
  retailFloatMax: 20,
  settlementMode: '日清月结（现货 15 分钟 / 零售 24 时段）',
  waterPeriods: {
    dry: {
      code: 'dry',
      name: '枯水期（1–4月、12月）',
      monthLabel: '2026年12月',
      midLongCap: 415.63,
      centralizedAvgPrice: 406.5,
      baseSpotAvg: 448.0,
      hydroFactor: 0.62,
      marketPowerMitigation: true,
      mitigationNote: '枯水期所有发电主体具备较强市场力，常态化实施市场力缓解机制',
    },
    flat: {
      code: 'flat',
      name: '平水期（5月、11月）',
      monthLabel: '2026年11月',
      midLongCap: 333.84,
      centralizedAvgPrice: 318.2,
      baseSpotAvg: 332.0,
      hydroFactor: 0.82,
      marketPowerMitigation: false,
      mitigationNote: '平水期供需相对均衡，按常规中长期+现货双轨运行',
    },
    wet: {
      code: 'wet',
      name: '丰水期（6–10月）',
      monthLabel: '2026年08月',
      midLongCap: 211.43,
      centralizedAvgPrice: 186.4,
      baseSpotAvg: 162.0,
      hydroFactor: 1.18,
      marketPowerMitigation: false,
      mitigationNote: '丰水期水电大发；当电力供需比≤1.01或电量供需比≤1.25时触发市场力缓解',
    },
  },
};

export function createMarketAndGroupSor() {
  let orderSeq = 202612041;
  let preAuditSeq = 9001;
  let retailQuoteSeq = 5001;
  let vppBidSeq = 6001;
  let storageSeq = 7001;
  let greenDirectSeq = 8001;

  const vppBusRegistry = [
    {
      busCode: 'BUS-220-MSN',
      busName: '220kV眉山南变',
      region: '眉山片区',
      customerId: 'CUST-SC-01',
      customerName: '眉山锂电正极材料基地',
      resourceMix: '烧结窑炉错峰 + 园区分布式储能 12MW',
      maxRegulatedMw: 32,
      maxFillMw: 18,
      rampMinutes: 10,
      nodalPremiumYuanPerMwh: 18.5,
      subsidyYuanPerMwh: 120,
      complianceRatePct: 96.4,
    },
    {
      busCode: 'BUS-220-DYD',
      busName: '220kV德阳东变',
      region: '德阳片区',
      customerId: 'CUST-SC-02',
      customerName: '德阳特种合金冶炼公司',
      resourceMix: '电弧炉可中断负荷 + 晚峰避让机组',
      maxRegulatedMw: 46,
      maxFillMw: 24,
      rampMinutes: 5,
      nodalPremiumYuanPerMwh: 26.0,
      subsidyYuanPerMwh: 135,
      complianceRatePct: 97.8,
    },
    {
      busCode: 'BUS-220-GXX',
      busName: '220kV高新西变',
      region: '成都高新',
      customerId: 'CUST-SC-03',
      customerName: '成都高新电子精密制造园',
      resourceMix: '洁净厂房冷机群控 + 屋顶光储微网',
      maxRegulatedMw: 22,
      maxFillMw: 14,
      rampMinutes: 15,
      nodalPremiumYuanPerMwh: 14.2,
      subsidyYuanPerMwh: 110,
      complianceRatePct: 95.1,
    },
    {
      busCode: 'BUS-220-TFN',
      busName: '220kV天府南变',
      region: '天府新区',
      customerId: 'CUST-SC-04',
      customerName: '天府新区智算数据中心集群',
      resourceMix: '算力离线训练迁移 + 液冷蓄冷 + UPS协同',
      maxRegulatedMw: 28,
      maxFillMw: 20,
      rampMinutes: 8,
      nodalPremiumYuanPerMwh: 21.4,
      subsidyYuanPerMwh: 125,
      complianceRatePct: 98.2,
    },
    {
      busCode: 'BUS-220-YBB',
      busName: '220kV宜宾北变',
      region: '宜宾片区',
      customerId: 'CUST-SC-05',
      customerName: '宜宾绿色化工产业园',
      resourceMix: '电解槽柔控 + 园区冰蓄冷负荷',
      maxRegulatedMw: 24,
      maxFillMw: 16,
      rampMinutes: 12,
      nodalPremiumYuanPerMwh: 16.0,
      subsidyYuanPerMwh: 115,
      complianceRatePct: 94.7,
    },
    {
      busCode: 'BUS-220-JJ',
      busName: '220kV锦江变',
      region: '成都主城',
      customerId: 'CUST-SC-06',
      customerName: '成都主城商业综合体联盟',
      resourceMix: '楼宇空调柔性群控 + 860枪有序充电桩',
      maxRegulatedMw: 18,
      maxFillMw: 15,
      rampMinutes: 15,
      nodalPremiumYuanPerMwh: 23.8,
      subsidyYuanPerMwh: 130,
      complianceRatePct: 93.5,
    },
  ];

  const storageStations = [
    {
      stationId: 'ESS-SC-01',
      name: '华能天府南 100MW/200MWh 独立储能电站',
      busCode: 'BUS-220-TFN',
      bus220kv: '220kV天府南变',
      ratedPowerMw: 100,
      capacityMwh: 200,
      roundTripEff: 0.88,
      socMinPct: 10,
      socMaxPct: 90,
      initSocPct: 22,
      degradationYuanPerMwh: 38,
      maxDailyCycles: 2.0,
      status: 'AGC/现货双模在线',
    },
    {
      stationId: 'ESS-SC-02',
      name: '华能宜宾北 50MW/100MWh 构网型独立储能',
      busCode: 'BUS-220-YBB',
      bus220kv: '220kV宜宾北变',
      ratedPowerMw: 50,
      capacityMwh: 100,
      roundTripEff: 0.89,
      socMinPct: 10,
      socMaxPct: 90,
      initSocPct: 26,
      degradationYuanPerMwh: 34,
      maxDailyCycles: 2.0,
      status: '构网型调频+现货在线',
    },
  ];

  const greenDirectAssets = [
    {
      assetId: 'GRN-SC-01',
      customerId: 'CUST-SC-04',
      customerName: '天府新区智算数据中心集群',
      bus220kv: '220kV天府南变',
      lineCapMw: 130,
      baseDailyLoadMwh: 2140,
      sources: '华能宝兴河水电（65MW）+ 凉山风电（40MW）+ 攀西光伏（45MW）',
      hydroRatedMw: 65,
      windRatedMw: 40,
      solarRatedMw: 45,
      greenPremiumYuanPerMwh: 16.5,
      gecValueYuanPerCert: 24,
      co2FactorTonPerMwh: 0.5366,
      linkedStorageId: 'ESS-SC-01',
    },
    {
      assetId: 'GRN-SC-02',
      customerId: 'CUST-SC-03',
      customerName: '成都高新电子精密制造园',
      bus220kv: '220kV高新西变',
      lineCapMw: 165,
      baseDailyLoadMwh: 2680,
      sources: '华能康定水电（82MW）+ 德昌风电（48MW）+ 川西光伏（55MW）',
      hydroRatedMw: 82,
      windRatedMw: 48,
      solarRatedMw: 55,
      greenPremiumYuanPerMwh: 14.8,
      gecValueYuanPerCert: 24,
      co2FactorTonPerMwh: 0.5366,
      linkedStorageId: 'ESS-SC-01',
    },
    {
      assetId: 'GRN-SC-03',
      customerId: 'CUST-SC-01',
      customerName: '眉山锂电正极材料基地',
      bus220kv: '220kV眉山南变',
      lineCapMw: 210,
      baseDailyLoadMwh: 3820,
      sources: '华能大渡河水电（120MW）+ 凉山风电（55MW）+ 攀枝花光伏（65MW）',
      hydroRatedMw: 120,
      windRatedMw: 55,
      solarRatedMw: 65,
      greenPremiumYuanPerMwh: 13.2,
      gecValueYuanPerCert: 22,
      co2FactorTonPerMwh: 0.5366,
      linkedStorageId: 'ESS-SC-02',
    },
  ];

  const vppBidSubmissions = [
    {
      bidNo: 'SC-VPP-20266000',
      waterPeriod: 'dry',
      busCount: 6,
      totalShaveMw: 138.4,
      totalResponseMwh: 553.6,
      estNetProfitYuan: 62480,
      operator: 'VPP调度官 · 赵工',
      signedAt: '2026-12-29 11:30:00',
      status: '已按220kV母线拆分报送交易中心',
    },
  ];

  const storageSchedules = [
    {
      scheduleNo: 'SC-ESS-20267000',
      stationId: 'ESS-SC-01',
      stationName: '华能天府南 100MW/200MWh 独立储能电站',
      mode: '零售偏差对冲协同',
      waterPeriod: 'dry',
      chargeMwh: 312.0,
      dischargeMwh: 274.6,
      dailyCycles: 1.56,
      estNetProfitYuan: 71840,
      operator: '储能交易官 · 周工',
      signedAt: '2026-12-29 11:45:00',
      status: '已签批下发AGC/现货申报队列',
    },
  ];

  const greenDirectBids = [
    {
      bidNo: 'SC-GRN-20268000',
      assetId: 'GRN-SC-01',
      customerName: '天府新区智算数据中心集群',
      bus220kv: '220kV天府南变',
      waterPeriod: 'dry',
      targetGreenRatioPct: 75,
      matchRatePct: 91.4,
      directGreenMwh: 1582.5,
      gecCount: 1582,
      estNetValueYuan: 48620,
      operator: '绿电经理 · 孙工',
      signedAt: '2026-12-29 14:10:00',
      status: '已报送96点绿电直连申报曲线',
    },
  ];

  const retailQuotes = [
    {
      quoteNo: 'SC-RT-20265000',
      customerName: '成都高新电子精密制造园',
      industry: '先进制造',
      highEnergy: false,
      annualMwh: 960000,
      linkedRatioPct: 80,
      floatSpread: 14.2,
      expectedUnitMargin: 11.8,
      annualExpectedMarginWan: 1132.8,
      riskLevel: 'LOW',
      operator: '营销总监 · 林工',
      signedAt: '2026-12-26 17:12:00',
      status: '已签批归档·待交易中心电子签章',
    },
  ];

  const customers = [
    {
      id: 'CUST-SC-01',
      name: '眉山锂电正极材料基地',
      industry: '高耗能·新能源材料',
      highEnergy: true,
      packageType: '联动+浮动（无中长期上限）',
      floatSpread: 11.5,
      baseDailyMwh: 3820,
      profile: 'continuous_heavy',
      creditGrade: 'AA',
      bus220kv: '220kV眉山南变',
    },
    {
      id: 'CUST-SC-02',
      name: '德阳特种合金冶炼公司',
      industry: '高耗能·冶金',
      highEnergy: true,
      packageType: '联动+浮动（无中长期上限）',
      floatSpread: 9.8,
      baseDailyMwh: 3150,
      profile: 'evening_spike',
      creditGrade: 'A',
      bus220kv: '220kV德阳东变',
    },
    {
      id: 'CUST-SC-03',
      name: '成都高新电子精密制造园',
      industry: '先进制造',
      highEnergy: false,
      packageType: '联动+浮动（24时段）',
      floatSpread: 14.2,
      baseDailyMwh: 2680,
      profile: 'double_peak',
      creditGrade: 'AAA',
      bus220kv: '220kV高新西变',
    },
    {
      id: 'CUST-SC-04',
      name: '天府新区智算数据中心集群',
      industry: '数据中心',
      highEnergy: false,
      packageType: '联动+浮动+绿电优先',
      floatSpread: 15.6,
      baseDailyMwh: 2140,
      profile: 'flat_baseload',
      creditGrade: 'AAA',
      bus220kv: '220kV天府南变',
    },
    {
      id: 'CUST-SC-05',
      name: '宜宾绿色化工产业园',
      industry: '化工制造',
      highEnergy: true,
      packageType: '联动+浮动（无中长期上限）',
      floatSpread: 10.4,
      baseDailyMwh: 1580,
      profile: 'continuous_heavy',
      creditGrade: 'AA-',
      bus220kv: '220kV宜宾北变',
    },
    {
      id: 'CUST-SC-06',
      name: '成都主城商业综合体联盟',
      industry: '一般工商业',
      highEnergy: false,
      packageType: '联动+浮动（24时段）',
      floatSpread: 17.8,
      baseDailyMwh: 930,
      profile: 'commercial_peak',
      creditGrade: 'AA',
      bus220kv: '220kV锦江变',
    },
  ];

  // 各水期初始月度签约底账（默认枯水期略低于80%红线，便于开箱演示红线告警与人在回路闭环）
  const periodContracts = {
    dry: [
      {
        contractId: 'SC-YR-2026-001',
        type: '年度双边长协（华能在川电源）',
        volumeMwh: 238000,
        priceYuanPerMwh: 392.4,
        signedAt: '2025-12-22 16:40:00',
        channel: '四川电力交易平台（年度）',
      },
      {
        contractId: 'SC-MO-202612-08',
        type: '月度双边协商（省内水火打捆）',
        volumeMwh: 74000,
        priceYuanPerMwh: 403.8,
        signedAt: '2026-11-24 14:15:00',
        channel: '四川电力交易平台（月度）',
      },
      {
        contractId: 'SC-MO-202612-19',
        type: '月度常规直购集中交易',
        volumeMwh: 36500,
        priceYuanPerMwh: 406.5,
        signedAt: '2026-11-27 10:30:00',
        channel: '四川电力交易平台（集中）',
      },
    ],
    flat: [
      {
        contractId: 'SC-YR-2026-002',
        type: '年度双边长协（华能在川电源）',
        volumeMwh: 245000,
        priceYuanPerMwh: 309.5,
        signedAt: '2025-12-22 16:45:00',
        channel: '四川电力交易平台（年度）',
      },
      {
        contractId: 'SC-MO-202611-11',
        type: '月度双边+集中直购',
        volumeMwh: 112000,
        priceYuanPerMwh: 318.2,
        signedAt: '2026-10-26 15:00:00',
        channel: '四川电力交易平台（月度）',
      },
    ],
    wet: [
      {
        contractId: 'SC-YR-2026-003',
        type: '年度丰水期水电长协',
        volumeMwh: 268000,
        priceYuanPerMwh: 179.0,
        signedAt: '2025-12-23 11:20:00',
        channel: '四川电力交易平台（年度）',
      },
      {
        contractId: 'SC-MO-202608-05',
        type: '月度水电增量集中交易',
        volumeMwh: 116000,
        priceYuanPerMwh: 186.4,
        signedAt: '2026-07-25 13:50:00',
        channel: '四川电力交易平台（集中）',
      },
    ],
  };

  // 集团财务/ERP 月结正式账（月末关账滞后，作为 SoR 权威底账只读镜像）
  const groupFinanceLedger = {
    systemName: '华能集团 ERP + 财务共享中心（SoR · 保持不动）',
    exchangeName: '四川电力交易中心官方平台（SoR · 权威底账）',
    lastClosedMonth: '2026-11',
    closedRevenueYuan: 138_420_000,
    closedPowerCostYuan: 132_950_000,
    closedGrossMarginYuan: 5_470_000,
    sameControllerOtherSalesMwh: 2_620_000, // 同实控人其他售电主体月度合计（约占全省12.6%）
    preAuditBatches: [
      {
        batchNo: 'PRE-20261229-9000',
        settleDate: '2026-12-29',
        netMarginYuan: 184260,
        status: '已通过财务预审校验（待月结汇总回写ERP）',
        createdAt: '2026-12-29 23:58:10',
      },
    ],
  };

  function nowStr() {
    return new Date().toISOString().replace('T', ' ').slice(0, 19);
  }

  return {
    getSnapshot(waterPeriod = 'dry') {
      const contracts = periodContracts[waterPeriod] || periodContracts.dry;
      const totalContractMwh = contracts.reduce((s, c) => s + c.volumeMwh, 0);
      const weightedPrice =
        totalContractMwh > 0
          ? contracts.reduce((s, c) => s + c.volumeMwh * c.priceYuanPerMwh, 0) / totalContractMwh
          : 0;

      return {
        syncedAt: nowStr(),
        syncMode: '只读镜像同步（T+5min）+ 人工签批后受控写回',
        rules: SICHUAN_RULES,
        waterRule: SICHUAN_RULES.waterPeriods[waterPeriod] || SICHUAN_RULES.waterPeriods.dry,
        customers: structuredClone(customers),
        contracts: structuredClone(contracts),
        totalContractMwh: Math.round(totalContractMwh),
        weightedContractPrice: Number(weightedPrice.toFixed(2)),
        groupFinanceLedger: structuredClone(groupFinanceLedger),
        retailQuotes: structuredClone(retailQuotes),
        vppBusRegistry: structuredClone(vppBusRegistry),
        storageStations: structuredClone(storageStations),
        greenDirectAssets: structuredClone(greenDirectAssets),
        vppBidSubmissions: structuredClone(vppBidSubmissions),
        storageSchedules: structuredClone(storageSchedules),
        greenDirectBids: structuredClone(greenDirectBids),
      };
    },

    recordRetailQuote({
      customerName,
      industry,
      highEnergy,
      annualMwh,
      linkedRatioPct,
      floatSpread,
      expectedUnitMargin,
      annualExpectedMarginWan,
      riskLevel,
      operator,
      comment,
    }) {
      const spread = Number(floatSpread);
      if (Number.isNaN(spread) || spread < SICHUAN_RULES.retailFloatMin || spread > SICHUAN_RULES.retailFloatMax) {
        throw new Error(
          `违规拦截：四川零售套餐浮动价格须在 ${SICHUAN_RULES.retailFloatMin}–${SICHUAN_RULES.retailFloatMax} 元/MWh 区间内（当前申报 ${spread} 元/MWh）`
        );
      }
      if (!customerName || Number(annualMwh) <= 0) {
        throw new Error('客户名称与年用电量必须有效');
      }
      retailQuoteSeq += 1;
      const quote = {
        quoteNo: `SC-RT-2026${retailQuoteSeq}`,
        customerName: String(customerName).trim(),
        industry: industry || '大工业用户',
        highEnergy: Boolean(highEnergy),
        annualMwh: Math.round(Number(annualMwh)),
        linkedRatioPct: Number(linkedRatioPct),
        floatSpread: Number(spread.toFixed(2)),
        expectedUnitMargin: Number(Number(expectedUnitMargin).toFixed(2)),
        annualExpectedMarginWan: Number(Number(annualExpectedMarginWan).toFixed(1)),
        riskLevel: riskLevel || 'LOW',
        operator: (operator || '大客户总监 · 王工').trim(),
        comment: comment || '经精算压力测试与风控条款核验后同意报价',
        signedAt: nowStr(),
        status: '已签批归档·已推送交易中心零售合同草案',
      };
      retailQuotes.unshift(quote);
      return quote;
    },

    recordPortfolioOrders({ waterPeriod, legs, operator, strategyName }) {
      const waterRule = SICHUAN_RULES.waterPeriods[waterPeriod] || SICHUAN_RULES.waterPeriods.dry;
      if (!Array.isArray(legs) || legs.length === 0) {
        throw new Error('组合执行指令不能为空');
      }
      const validLegs = legs.filter((l) => Number(l.volumeMwh) > 0);
      if (validLegs.length === 0) {
        throw new Error('所有通道拟增持电量均为 0，无需下单');
      }

      let totalAddMwh = 0;
      for (const leg of validLegs) {
        const chName = leg.channelName || leg.name || leg.channel || '交易通道';
        const vol = Math.round(Number(leg.volumeMwh));
        const price = Number(leg.limitPrice);
        if (price > waterRule.midLongCap) {
          throw new Error(
            `违规拦截：通道【${chName}】限价 ${price} 元/MWh 超过${waterRule.name}限价上限 ${waterRule.midLongCap} 元/MWh`
          );
        }
        totalAddMwh += vol;
      }

      const monthlyMarketMwh = SICHUAN_RULES.annualMarketScaleMwh / 12;
      const currentTotal = (periodContracts[waterPeriod] || []).reduce((s, c) => s + c.volumeMwh, 0);
      const projectedShare =
        (groupFinanceLedger.sameControllerOtherSalesMwh + currentTotal + totalAddMwh) / monthlyMarketMwh;
      if (projectedShare > SICHUAN_RULES.sameControllerCapRatio) {
        throw new Error(
          `违规拦截：组合执行后同实控人签约占比将达 ${(projectedShare * 100).toFixed(2)}%，突破 20% 监管上限`
        );
      }

      const created = [];
      for (const leg of validLegs) {
        const chName = leg.channelName || leg.name || leg.channel || '交易通道';
        orderSeq += 1;
        const contractId = `SC-PO-${orderSeq}`;
        const rec = {
          contractId,
          type: `${chName}（P2运筹·${strategyName}）`,
          volumeMwh: Math.round(Number(leg.volumeMwh)),
          priceYuanPerMwh: Number(Number(leg.limitPrice).toFixed(2)),
          signedAt: nowStr(),
          channel: `受控组合写回 · 审批人：${operator}`,
        };
        periodContracts[waterPeriod].unshift(rec);
        created.push(rec);
      }
      return created;
    },

    recordIntradaySupplementOrder({ waterPeriod, volumeMwh, limitPrice, operator, proposalId }) {
      const waterRule = SICHUAN_RULES.waterPeriods[waterPeriod] || SICHUAN_RULES.waterPeriods.dry;
      if (volumeMwh <= 0) {
        throw new Error('补签电量必须大于 0 MWh');
      }
      if (limitPrice > waterRule.midLongCap) {
        throw new Error(`违规拦截：申报限价 ${limitPrice} 元/MWh 超过${waterRule.name}限价上限 ${waterRule.midLongCap} 元/MWh`);
      }

      const monthlyMarketMwh = SICHUAN_RULES.annualMarketScaleMwh / 12;
      const currentTotal = (periodContracts[waterPeriod] || []).reduce((s, c) => s + c.volumeMwh, 0);
      const projectedShare =
        (groupFinanceLedger.sameControllerOtherSalesMwh + currentTotal + volumeMwh) / monthlyMarketMwh;
      if (projectedShare > SICHUAN_RULES.sameControllerCapRatio) {
        throw new Error('违规拦截：成交后将突破同一实际控制人 20% 签约电量上限');
      }

      orderSeq += 1;
      const contractId = `SC-IN-${orderSeq}`;
      const record = {
        contractId,
        type: `月内连续开市补签（关联草案 ${proposalId}）`,
        volumeMwh: Math.round(volumeMwh),
        priceYuanPerMwh: Number(limitPrice.toFixed(2)),
        signedAt: nowStr(),
        channel: `受控API写回 · 审批人：${operator}`,
      };
      periodContracts[waterPeriod].unshift(record);
      return record;
    },

    recordShadowPreAudit({ settleDate, netMarginYuan, note }) {
      preAuditSeq += 1;
      const batch = {
        batchNo: `PRE-${settleDate.replaceAll('-', '')}-${preAuditSeq}`,
        settleDate,
        netMarginYuan: Math.round(netMarginYuan),
        status: note || '影子日清预审通过·待月结汇总回写集团FSSC',
        createdAt: nowStr(),
      };
      groupFinanceLedger.preAuditBatches.unshift(batch);
      if (groupFinanceLedger.preAuditBatches.length > 10) {
        groupFinanceLedger.preAuditBatches.pop();
      }
      return batch;
    },

    // ==================== P3 受控写回（母线级 VPP / 独立储能 / 绿电直连） ====================
    recordVppBusBids({ waterPeriod, busBids, operator, comment }) {
      if (!Array.isArray(busBids) || busBids.length === 0) {
        throw new Error('违规拦截：四川 VPP 必须按 220kV 母线拆分申报，申报列表不能为空');
      }
      const seenBuses = new Set();
      let totalShaveMw = 0;
      let totalResponseMwh = 0;
      let estNetProfitYuan = 0;

      for (const b of busBids) {
        if (!b.busCode) {
          throw new Error('违规拦截：禁止跨母线混报，每条申报必须绑定唯一 220kV 母线编码');
        }
        const reg = vppBusRegistry.find((r) => r.busCode === b.busCode);
        if (!reg) {
          throw new Error(`违规拦截：母线编码【${b.busCode}】未在四川电力交易中心注册`);
        }
        if (seenBuses.has(b.busCode)) {
          throw new Error(`违规拦截：母线【${reg.busName}】存在重复聚合申报`);
        }
        seenBuses.add(b.busCode);

        const mw = Number(b.declaredMw || 0);
        const price = Number(b.bidPriceYuanPerMwh ?? 0);
        if (mw < 0 || mw > reg.maxRegulatedMw + 0.01) {
          throw new Error(
            `违规拦截：母线【${reg.busName}】申报削峰 ${mw} MW 超过注册可调上限 ${reg.maxRegulatedMw} MW`
          );
        }
        if (price < SICHUAN_RULES.spotFloorYuanPerMwh || price > SICHUAN_RULES.spotCapYuanPerMwh) {
          throw new Error(
            `违规拦截：母线【${reg.busName}】申报价格 ${price} 元/MWh 超出四川现货限价区间 0–800 元/MWh`
          );
        }
        totalShaveMw += mw;
        totalResponseMwh += Number(b.responseMwh || mw * 4);
        estNetProfitYuan += Number(b.netProfitYuan || 0);
      }

      if (totalShaveMw <= 0) {
        throw new Error('总申报可调容量必须大于 0 MW');
      }

      vppBidSeq += 1;
      const rec = {
        bidNo: `SC-VPP-2026${vppBidSeq}`,
        waterPeriod: waterPeriod || 'dry',
        busCount: busBids.length,
        totalShaveMw: Number(totalShaveMw.toFixed(1)),
        totalResponseMwh: Number(totalResponseMwh.toFixed(1)),
        estNetProfitYuan: Math.round(estNetProfitYuan),
        operator: operator || 'VPP调度官',
        comment: comment || '',
        signedAt: nowStr(),
        status: '已按220kV母线拆分报送交易中心',
      };
      vppBidSubmissions.unshift(rec);
      if (vppBidSubmissions.length > 12) vppBidSubmissions.pop();
      return rec;
    },

    recordStorageSchedule({ stationId, waterPeriod, mode, hourly24, summary, operator, comment }) {
      const station = storageStations.find((s) => s.stationId === stationId);
      if (!station) {
        throw new Error(`违规拦截：未找到已注册独立储能电站【${stationId}】`);
      }
      if (!Array.isArray(hourly24) || hourly24.length !== 24) {
        throw new Error('违规拦截：独立储能日前申报必须包含完整 24 时段功率与 SOC 校验曲线');
      }
      for (const h of hourly24) {
        const p = Number(h.powerMw || 0);
        const soc = Number(h.socPct);
        const bidPx = Number(h.bidPrice ?? h.spotPrice ?? 0);
        if (Math.abs(p) > station.ratedPowerMw + 0.01) {
          throw new Error(
            `违规拦截：${h.label} 申报功率 ${p} MW 超过电站额定功率上限 ±${station.ratedPowerMw} MW`
          );
        }
        if (soc < station.socMinPct - 0.2 || soc > station.socMaxPct + 0.2) {
          throw new Error(
            `违规拦截：${h.label} 预测 SOC ${soc.toFixed(1)}% 突破电池安全红线 [${station.socMinPct}%–${station.socMaxPct}%]`
          );
        }
        if (bidPx < SICHUAN_RULES.spotFloorYuanPerMwh || bidPx > SICHUAN_RULES.spotCapYuanPerMwh) {
          throw new Error(`违规拦截：${h.label} 申报电价 ${bidPx} 元/MWh 超出 0–800 元/MWh 现货限价`);
        }
      }
      const cycles = Number(summary?.dailyCycles || 0);
      if (cycles > station.maxDailyCycles + 0.01) {
        throw new Error(
          `违规拦截：等效日循环次数 ${cycles.toFixed(2)} 次超过电站寿命约束上限 ${station.maxDailyCycles} 次/日`
        );
      }

      storageSeq += 1;
      const rec = {
        scheduleNo: `SC-ESS-2026${storageSeq}`,
        stationId: station.stationId,
        stationName: station.name,
        mode: mode || '套利优先',
        waterPeriod: waterPeriod || 'dry',
        chargeMwh: Number((summary?.chargeMwh || 0).toFixed(1)),
        dischargeMwh: Number((summary?.dischargeMwh || 0).toFixed(1)),
        dailyCycles: Number(cycles.toFixed(2)),
        estNetProfitYuan: Math.round(summary?.netProfitYuan || 0),
        operator: operator || '储能交易官',
        comment: comment || '',
        signedAt: nowStr(),
        status: '已签批下发AGC/现货申报队列',
      };
      storageSchedules.unshift(rec);
      if (storageSchedules.length > 12) storageSchedules.pop();
      return rec;
    },

    recordGreenDirectBid({ assetId, waterPeriod, targetGreenRatioPct, hourly24, summary, operator, comment }) {
      const asset = greenDirectAssets.find((a) => a.assetId === assetId);
      if (!asset) {
        throw new Error(`违规拦截：未找到已备案绿电直连资产【${assetId}】`);
      }
      const ratio = Number(targetGreenRatioPct);
      if (Number.isNaN(ratio) || ratio < 30 || ratio > 100) {
        throw new Error('违规拦截：绿电直连目标比例必须在 30%–100% 区间内');
      }
      if (!Array.isArray(hourly24) || hourly24.length !== 24) {
        throw new Error('违规拦截：绿电直连曲线申报必须包含完整 24 时段匹配曲线');
      }
      for (const h of hourly24) {
        const directMw = Number(h.declaredDirectMw || 0);
        if (directMw > asset.lineCapMw + 0.01) {
          throw new Error(
            `违规拦截：${h.label} 绿电直连申报 ${directMw.toFixed(1)} MW 超过物理专线容量上限 ${asset.lineCapMw} MW`
          );
        }
      }
      const waterRule = SICHUAN_RULES.waterPeriods[waterPeriod] || SICHUAN_RULES.waterPeriods.dry;
      const greenPrice = Number(summary?.greenContractPrice || 0);
      if (greenPrice > waterRule.midLongCap + 30) {
        throw new Error(
          `违规拦截：绿电结算均价 ${greenPrice.toFixed(2)} 元/MWh 超过${waterRule.name}绿电合理溢价上限 ${(waterRule.midLongCap + 30).toFixed(2)} 元/MWh`
        );
      }

      greenDirectSeq += 1;
      const rec = {
        bidNo: `SC-GRN-2026${greenDirectSeq}`,
        assetId: asset.assetId,
        customerName: asset.customerName,
        bus220kv: asset.bus220kv,
        waterPeriod: waterPeriod || 'dry',
        targetGreenRatioPct: ratio,
        matchRatePct: Number((summary?.matchRatePct || 0).toFixed(1)),
        directGreenMwh: Number((summary?.directGreenMwh || 0).toFixed(1)),
        gecCount: Math.round(summary?.gecCount || 0),
        estNetValueYuan: Math.round(summary?.netValueYuan || 0),
        operator: operator || '绿电经理',
        comment: comment || '',
        signedAt: nowStr(),
        status: '已报送96点绿电直连申报曲线',
      };
      greenDirectBids.unshift(rec);
      if (greenDirectBids.length > 12) greenDirectBids.pop();
      return rec;
    },
  };
}
