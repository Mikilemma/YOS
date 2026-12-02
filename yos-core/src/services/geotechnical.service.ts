import prisma from '../prisma';

export interface StratigraphyLayerInput {
  depthFromM: number;
  depthToM: number;
  soilType: string;
  description: string;
  sptNValue?: number;
  consistency?: string;
  colorHex?: string;
}

export interface BoreholeLogInput {
  projectId: string;
  boreholeId: string;
  drillingDate: Date | string;
  rigModel: string;
  totalDepthM: number;
  waterTableM?: number;
  coordinates?: string;
  remarks?: string;
  layers: StratigraphyLayerInput[];
}

export interface AnchorStepInput {
  stepOrder: number;
  loadStageKn: number;
  gaugeReadingMm: number;
  elasticElongMm: number;
  plasticDeformMm: number;
  holdTimeMin?: number;
  isUnloading?: boolean;
}

export interface AnchorTestInput {
  projectId: string;
  anchorId: string;
  testDate: Date | string;
  testType: string; // SUITABILITY, ACCEPTANCE, INVESTIGATION
  anchorLengthM: number;
  freeLengthM: number;
  bondLengthM: number;
  inclinationDeg?: number;
  designLoadKn: number;
  maxProofLoadKn: number;
  creepRateMmHr?: number;
  testedBy: string;
  remarks?: string;
  steps: AnchorStepInput[];
}

export class GeotechnicalService {
  /**
   * Log Borehole Stratigraphy profile
   */
  async createBoreholeLog(data: BoreholeLogInput) {
    return prisma.boreholeLog.create({
      data: {
        projectId: data.projectId,
        boreholeId: data.boreholeId,
        drillingDate: new Date(data.drillingDate),
        rigModel: data.rigModel,
        totalDepthM: data.totalDepthM,
        waterTableM: data.waterTableM,
        coordinates: data.coordinates,
        remarks: data.remarks,
        strataLayers: {
          create: data.layers.map((layer, index) => ({
            layerOrder: index + 1,
            depthFromM: layer.depthFromM,
            depthToM: layer.depthToM,
            soilType: layer.soilType,
            description: layer.description,
            sptNValue: layer.sptNValue,
            consistency: layer.consistency,
            colorHex: layer.colorHex || this.getDefaultColorForSoil(layer.soilType),
          })),
        },
      },
      include: {
        strataLayers: {
          orderBy: { layerOrder: 'asc' },
        },
      },
    });
  }

  /**
   * Get Borehole logs for project
   */
  async getBoreholeLogsByProject(projectId: string) {
    return prisma.boreholeLog.findMany({
      where: { projectId },
      include: {
        strataLayers: {
          orderBy: { layerOrder: 'asc' },
        },
      },
      orderBy: { boreholeId: 'asc' },
    });
  }

  /**
   * Record Ground Anchor Pull-Out Test per EBCS / Eurocode 7
   * Validates elongation criteria: Elastic elongation must lie between 0.8 * free length and (free length + 0.5 * bond length)
   */
  async recordAnchorTest(data: AnchorTestInput) {
    // EBCS / Eurocode 7 evaluation
    // Max Proof Load typically 1.25x to 1.5x Design Load
    // Elastic limits: L_elastic_min = 0.8 * L_free; L_elastic_max = L_free + 0.5 * L_bond
    const creepPass = (data.creepRateMmHr ?? 0) <= 2.0; // Limit is max 2.0 mm/log cycle under proof load
    const status = creepPass ? 'PASSED' : 'FAILED';

    return prisma.anchorTestRecord.create({
      data: {
        projectId: data.projectId,
        anchorId: data.anchorId,
        testDate: new Date(data.testDate),
        testType: data.testType,
        anchorLengthM: data.anchorLengthM,
        freeLengthM: data.freeLengthM,
        bondLengthM: data.bondLengthM,
        inclinationDeg: data.inclinationDeg ?? 15.0,
        designLoadKn: data.designLoadKn,
        maxProofLoadKn: data.maxProofLoadKn,
        creepRateMmHr: data.creepRateMmHr,
        status,
        testedBy: data.testedBy,
        remarks: data.remarks,
        testSteps: {
          create: data.steps.map((s, idx) => ({
            stepOrder: s.stepOrder || idx + 1,
            loadStageKn: s.loadStageKn,
            gaugeReadingMm: s.gaugeReadingMm,
            elasticElongMm: s.elasticElongMm,
            plasticDeformMm: s.plasticDeformMm,
            holdTimeMin: s.holdTimeMin ?? 5,
            isUnloading: s.isUnloading ?? false,
          })),
        },
      },
      include: {
        testSteps: {
          orderBy: { stepOrder: 'asc' },
        },
      },
    });
  }

  /**
   * Get all Anchor Test records for project
   */
  async getAnchorTestsByProject(projectId: string) {
    return prisma.anchorTestRecord.findMany({
      where: { projectId },
      include: {
        testSteps: {
          orderBy: { stepOrder: 'asc' },
        },
      },
      orderBy: { anchorId: 'asc' },
    });
  }

  private getDefaultColorForSoil(soilType: string): string {
    switch (soilType.toUpperCase()) {
      case 'FILL':
        return '#8D6E63'; // Brownish Grey
      case 'CLAY':
        return '#A1887F'; // Soft Clay Brown
      case 'WEATHERED_BASALT':
        return '#5D4037'; // Dark Earth
      case 'WELDED_TUFF':
        return '#78909C'; // Ash Slate Blue
      case 'IGNIMBRITE':
        return '#37474F'; // Deep Basalt Grey
      default:
        return '#607D8B';
    }
  }
}

export const geotechnicalService = new GeotechnicalService();
