-- AlterTable
ALTER TABLE "locadora" ADD COLUMN     "cerca_lat" DECIMAL(10,7),
ADD COLUMN     "cerca_lng" DECIMAL(10,7),
ADD COLUMN     "cerca_raio_km" DECIMAL(6,2);
