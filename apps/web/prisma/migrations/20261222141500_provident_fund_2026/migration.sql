-- The provident fund by the rules of 2026 (22 December 2026; packages/contracts v1/payroll.ts PF_RATES): what the office
-- says of a person's place in the pension scheme, on the salary it dates from; of a special or another earning that is
-- not wages; and of arrears, how much of them is wages and which months they belong to. Every column starts empty, or at
-- what the law takes when nothing is said, so no row changes its meaning.

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "arrearsFromMonth" TEXT,
ADD COLUMN     "arrearsPfPaise" INTEGER,
ADD COLUMN     "arrearsToMonth" TEXT;

-- AlterTable
ALTER TABLE "SalaryComponent" ADD COLUMN     "notWages" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "StaffSalary" ADD COLUMN     "pfPension" TEXT;
