import prisma from '../prisma';

export interface CreateStoreItemInput {
  itemCode: string;
  name: string;
  category: string;
  unit: string;
  unitPriceEtb: number;
  initialStock?: number;
  reorderLevel?: number;
  minimumStock?: number;
  binLocation: string;
}

export interface StockMovementInput {
  itemId: string;
  movementType: 'RECEIPT' | 'ISSUE' | 'RETURN' | 'ADJUSTMENT';
  quantity: number;
  projectId?: string;
  referenceDoc: string; // GRN-xxx or SIV-xxx
  batchNumber?: string;
  issuedTo?: string;
  remarks?: string;
}

export class StoreInventoryService {
  /**
   * Create new Store Item in Catalog
   */
  async createItem(data: CreateStoreItemInput) {
    return prisma.storeItem.create({
      data: {
        itemCode: data.itemCode,
        name: data.name,
        category: data.category,
        unit: data.unit,
        unitPriceEtb: data.unitPriceEtb,
        currentStock: data.initialStock ?? 0.0,
        reorderLevel: data.reorderLevel ?? 10.0,
        minimumStock: data.minimumStock ?? 5.0,
        binLocation: data.binLocation,
      },
    });
  }

  /**
   * Get all Store Items with stock status
   */
  async getInventoryList() {
    const items = await prisma.storeItem.findMany({
      include: {
        movements: {
          take: 5,
          orderBy: { movementDate: 'desc' },
        },
      },
      orderBy: { itemCode: 'asc' },
    });

    return items.map((item) => {
      let status: 'HEALTHY' | 'LOW_STOCK' | 'CRITICAL' = 'HEALTHY';
      if (item.currentStock <= item.minimumStock) {
        status = 'CRITICAL';
      } else if (item.currentStock <= item.reorderLevel) {
        status = 'LOW_STOCK';
      }

      return {
        ...item,
        status,
        totalValuationEtb: item.currentStock * item.unitPriceEtb,
      };
    });
  }

  /**
   * Record Stock Movement (GRN Receipt or SIV Issue)
   */
  async recordMovement(data: StockMovementInput) {
    return prisma.$transaction(async (tx) => {
      const item = await tx.storeItem.findUnique({
        where: { id: data.itemId },
      });

      if (!item) {
        throw new Error(`Store item with ID ${data.itemId} not found`);
      }

      let newStock = item.currentStock;
      if (data.movementType === 'RECEIPT' || data.movementType === 'RETURN') {
        newStock += data.quantity;
      } else if (data.movementType === 'ISSUE') {
        if (item.currentStock < data.quantity) {
          throw new Error(`Insufficient stock for ${item.name}. Available: ${item.currentStock}, Requested: ${data.quantity}`);
        }
        newStock -= data.quantity;
      } else if (data.movementType === 'ADJUSTMENT') {
        newStock = data.quantity;
      }

      // Update store item stock
      const updatedItem = await tx.storeItem.update({
        where: { id: item.id },
        data: { currentStock: newStock },
      });

      // Create stock card movement log
      const movement = await tx.storeStockMovement.create({
        data: {
          itemId: item.id,
          movementType: data.movementType,
          quantity: data.quantity,
          balanceAfter: newStock,
          unitCostEtb: item.unitPriceEtb,
          projectId: data.projectId || null,
          referenceDoc: data.referenceDoc,
          batchNumber: data.batchNumber || null,
          issuedTo: data.issuedTo || null,
          remarks: data.remarks || null,
        },
      });

      return {
        item: updatedItem,
        movement,
      };
    });
  }

  /**
   * Get Bin Card / Stock Card History for an item
   */
  async getItemBinCard(itemId: string) {
    const item = await prisma.storeItem.findUnique({
      where: { id: itemId },
      include: {
        movements: {
          include: {
            project: {
              select: { projectCode: true, projectName: true },
            },
          },
          orderBy: { movementDate: 'desc' },
        },
      },
    });

    if (!item) {
      throw new Error(`Item ${itemId} not found`);
    }

    return item;
  }
}

export const storeInventoryService = new StoreInventoryService();
