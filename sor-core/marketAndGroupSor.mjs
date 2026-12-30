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
  };
}
