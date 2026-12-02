import { PrismaClient } from '@prisma/client';
import { getDatabaseUrl } from '../src/database-url';

const prisma = new PrismaClient({ datasourceUrl: getDatabaseUrl() });

async function seedGeotechAndStore() {
  console.log('--- SEEDING GEOTECHNICAL BOREHOLES & STRATIGRAPHY ---');
  
  const kazanchis = await prisma.project.findUnique({
    where: { projectCode: 'YAF-2026-004' }
  });

  if (!kazanchis) {
    console.error('Kazanchis project not found!');
    return;
  }

  // 1. Borehole BH-01
  const existingBh = await prisma.boreholeLog.findFirst({
    where: { projectId: kazanchis.id, boreholeId: 'BH-01' }
  });

  if (!existingBh) {
    await prisma.boreholeLog.create({
      data: {
        projectId: kazanchis.id,
        boreholeId: 'BH-01',
        drillingDate: new Date('2026-09-05'),
        rigModel: 'Soilmec SR-45 EVO',
        totalDepthM: 32.0,
        waterTableM: 14.5,
        coordinates: 'N 09°01\'02.4" E 38°45\'52.1"',
        remarks: 'Perimeter shoring wall south-west corner borehole log. Deep basalt stratum verified.',
        strataLayers: {
          create: [
            {
              layerOrder: 1,
              depthFromM: 0.0,
              depthToM: 3.5,
              soilType: 'FILL',
              description: 'Urban silty clay fill with demolition gravel and basalt cobbles',
              sptNValue: 8,
              consistency: 'Medium Stiff',
              colorHex: '#8D6E63'
            },
            {
              layerOrder: 2,
              depthFromM: 3.5,
              depthToM: 11.0,
              soilType: 'CLAY',
              description: 'High plasticity reddish-brown expansive silty clay (Addis Ababa red clay)',
              sptNValue: 18,
              consistency: 'Very Stiff',
              colorHex: '#A1887F'
            },
            {
              layerOrder: 3,
              depthFromM: 11.0,
              depthToM: 18.5,
              soilType: 'WEATHERED_BASALT',
              description: 'Moderately to highly weathered fractured vesicular basalt, brown-grey',
              sptNValue: 45,
              consistency: 'Dense / Weak Rock',
              colorHex: '#5D4037'
            },
            {
              layerOrder: 4,
              depthFromM: 18.5,
              depthToM: 25.0,
              soilType: 'WELDED_TUFF',
              description: 'Compact grey welded volcanic tuff with pumice inclusions',
              sptNValue: 65,
              consistency: 'Moderately Hard Rock',
              colorHex: '#78909C'
            },
            {
              layerOrder: 5,
              depthFromM: 25.0,
              depthToM: 32.0,
              soilType: 'IGNIMBRITE',
              description: 'Fresh, sound, massive blue-grey ignimbrite bed. Ideal anchor bond zone.',
              sptNValue: 100,
              consistency: 'Hard Bedrock',
              colorHex: '#37474F'
            }
          ]
        }
      }
    });
    console.log('Borehole BH-01 created with 5 stratigraphy layers.');
  }

  // 2. Anchor Pull-Out Test Record (GA-ROW2-08)
  const existingAnchor = await prisma.anchorTestRecord.findFirst({
    where: { projectId: kazanchis.id, anchorId: 'GA-ROW2-08' }
  });

  if (!existingAnchor) {
    await prisma.anchorTestRecord.create({
      data: {
        projectId: kazanchis.id,
        anchorId: 'GA-ROW2-08',
        testDate: new Date('2026-11-18'),
        testType: 'ACCEPTANCE',
        anchorLengthM: 24.0,
        freeLengthM: 14.0,
        bondLengthM: 10.0,
        inclinationDeg: 15.0,
        designLoadKn: 380.0,
        maxProofLoadKn: 570.0, // 1.5 x Design Load
        creepRateMmHr: 0.65, // < 2.0 mm/hr limit -> PASSED
        status: 'PASSED',
        testedBy: 'Eng. Dawit Bekele (Lead Geotechnical Eng)',
        remarks: 'Proof load reached 570 kN with 60-min hold time. Elastic elongation confirmed within Eurocode 7 limits (9.8 mm observed vs 8.4mm min / 15.2mm max).',
        testSteps: {
          create: [
            { stepOrder: 1, loadStageKn: 0.0, gaugeReadingMm: 0.0, elasticElongMm: 0.0, plasticDeformMm: 0.0, holdTimeMin: 5, isUnloading: false },
            { stepOrder: 2, loadStageKn: 95.0, gaugeReadingMm: 2.1, elasticElongMm: 1.8, plasticDeformMm: 0.3, holdTimeMin: 5, isUnloading: false },
            { stepOrder: 3, loadStageKn: 190.0, gaugeReadingMm: 4.5, elasticElongMm: 3.9, plasticDeformMm: 0.6, holdTimeMin: 5, isUnloading: false },
            { stepOrder: 4, loadStageKn: 285.0, gaugeReadingMm: 6.9, elasticElongMm: 6.1, plasticDeformMm: 0.8, holdTimeMin: 5, isUnloading: false },
            { stepOrder: 5, loadStageKn: 380.0, gaugeReadingMm: 9.4, elasticElongMm: 8.3, plasticDeformMm: 1.1, holdTimeMin: 15, isUnloading: false },
            { stepOrder: 6, loadStageKn: 475.0, gaugeReadingMm: 11.9, elasticElongMm: 10.4, plasticDeformMm: 1.5, holdTimeMin: 15, isUnloading: false },
            { stepOrder: 7, loadStageKn: 570.0, gaugeReadingMm: 14.6, elasticElongMm: 12.8, plasticDeformMm: 1.8, holdTimeMin: 60, isUnloading: false },
            { stepOrder: 8, loadStageKn: 285.0, gaugeReadingMm: 7.8, elasticElongMm: 6.0, plasticDeformMm: 1.8, holdTimeMin: 5, isUnloading: true },
            { stepOrder: 9, loadStageKn: 0.0, gaugeReadingMm: 1.9, elasticElongMm: 0.0, plasticDeformMm: 1.9, holdTimeMin: 10, isUnloading: true }
          ]
        }
      }
    });
    console.log('Anchor Pull-Out Test GA-ROW2-08 created with 9 multi-stage load steps.');
  }

  // 3. Central Store Inventory Items & Movements
  console.log('--- SEEDING CENTRAL STORE ITEMS ---');
  const storeItemsData = [
    {
      itemCode: 'TOOL-BETEK-BK47',
      name: 'Betek BK47 Tungsten Carbide Round Shank Bullet Chisel (38/30mm)',
      category: 'CONSUMABLE_TOOLING',
      unit: 'PCS',
      unitPriceEtb: 4850.0,
      initialStock: 120.0,
      reorderLevel: 40.0,
      minimumStock: 20.0,
      binLocation: 'Akaki Central Yard - Bin R-04-A'
    },
    {
      itemCode: 'LUB-15W40-DRUM',
      name: 'TotalEnergies Rubia TIR 7400 15W-40 Heavy Duty Diesel Engine Oil (208L)',
      category: 'LUBRICANT',
      unit: 'DRUMS',
      unitPriceEtb: 86500.0,
      initialStock: 14.0,
      reorderLevel: 8.0,
      minimumStock: 4.0,
      binLocation: 'Lubricant Storage Bay - Rack 2'
    },
    {
      itemCode: 'FILT-CAT-1R0716',
      name: 'Caterpillar 1R-0716 High Efficiency Engine Oil Filter (SR-45 Rig)',
      category: 'FILTERS',
      unit: 'PCS',
      unitPriceEtb: 6200.0,
      initialStock: 28.0,
      reorderLevel: 12.0,
      minimumStock: 6.0,
      binLocation: 'Filter Rack F-02'
    },
    {
      itemCode: 'MAT-CEM-OPC42.5',
      name: 'Derba / Dangote Portland Pozzolana Cement Grade 42.5N (50kg Bag)',
      category: 'RAW_MATERIAL',
      unit: 'BAGS',
      unitPriceEtb: 1450.0,
      initialStock: 850.0,
      reorderLevel: 400.0,
      minimumStock: 150.0,
      binLocation: 'Shed C - Covered Dry Store'
    },
    {
      itemCode: 'SP-WEAR-PAD-SR45',
      name: 'Rotary Head Bronze Wear Pads Set for Soilmec SR-45 Mast Slides',
      category: 'SPARE_PARTS',
      unit: 'SETS',
      unitPriceEtb: 112000.0,
      initialStock: 2.0, // LOW STOCK ALERT
      reorderLevel: 4.0,
      minimumStock: 2.0,
      binLocation: 'Secure Spares Vault - S-11'
    }
  ];

  for (const itemData of storeItemsData) {
    const existing = await prisma.storeItem.findUnique({
      where: { itemCode: itemData.itemCode }
    });

    if (!existing) {
      const created = await prisma.storeItem.create({
        data: {
          itemCode: itemData.itemCode,
          name: itemData.name,
          category: itemData.category,
          unit: itemData.unit,
          unitPriceEtb: itemData.unitPriceEtb,
          currentStock: itemData.initialStock,
          reorderLevel: itemData.reorderLevel,
          minimumStock: itemData.minimumStock,
          binLocation: itemData.binLocation,
          movements: {
            create: [
              {
                movementType: 'RECEIPT',
                quantity: itemData.initialStock,
                balanceAfter: itemData.initialStock,
                unitCostEtb: itemData.unitPriceEtb,
                referenceDoc: 'GRN-2026-HQ-001',
                remarks: 'Initial Central Warehouse Stock intake verified by Storekeeper',
                issuedTo: 'Central Yard Master'
              }
            ]
          }
        }
      });
      console.log(`Created store item: ${created.itemCode} (${created.name})`);
    }
  }

  // Issue some BK47 bits to Kazanchis Project
  const bk47 = await prisma.storeItem.findUnique({ where: { itemCode: 'TOOL-BETEK-BK47' } });
  if (bk47 && bk47.currentStock === 120) {
    await prisma.$transaction([
      prisma.storeItem.update({
        where: { id: bk47.id },
        data: { currentStock: 95.0 }
      }),
      prisma.storeStockMovement.create({
        data: {
          itemId: bk47.id,
          movementType: 'ISSUE',
          quantity: 25.0,
          balanceAfter: 95.0,
          unitCostEtb: bk47.unitPriceEtb,
          projectId: kazanchis.id,
          referenceDoc: 'SIV-2026-KZ-042',
          issuedTo: 'Crew Lead - Rig SR-45 (Moges Belay)',
          remarks: 'Issued 25 replacement bullet teeth for heavy basalt drilling WBS-03'
        }
      })
    ]);
    console.log('Recorded SIV-2026-KZ-042: 25 BK47 teeth issued to Kazanchis.');
  }

  console.log('--- SEEDING COMPLETE ---');
}

seedGeotechAndStore()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
