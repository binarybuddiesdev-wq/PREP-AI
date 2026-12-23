import { Module } from '@nestjs/common';
import { TechExpertController } from './tech-expert.controller.js';
import { TechExpertService } from './tech-expert.service.js';
import { TheoryModule } from '../theory/theory.module.js';
import { MetricsModule } from '../metrics/metrics.module.js';

@Module({
  controllers: [TechExpertController],
  imports: [MetricsModule, TheoryModule],
  providers: [TechExpertService],
})
export class TechExpertModule {}
