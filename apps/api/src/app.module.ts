import { Module } from "@nestjs/common";
import {
  CountsController,
  DevController,
  GtfsRealtimeController,
  HealthController,
  NetworkController,
  StopsController,
  VehiclesController,
  WeatherController,
} from "./controllers";
import { COUNTS_STORE, createCountsStore } from "./counts.store";
import type { CountsStore } from "./counts.store";
import { DemoClock, FLEET, Fleet, networkFromEnv } from "./fleet";
import { WEATHER, weatherFromEnv } from "./weather";

@Module({
  controllers: [
    HealthController,
    NetworkController,
    VehiclesController,
    CountsController,
    StopsController,
    WeatherController,
    GtfsRealtimeController,
    DevController,
  ],
  providers: [
    { provide: COUNTS_STORE, useFactory: () => createCountsStore() },
    { provide: FLEET, useFactory: (store: CountsStore) => new Fleet(store, new DemoClock(), networkFromEnv()), inject: [COUNTS_STORE] },
    { provide: WEATHER, useFactory: () => weatherFromEnv() },
  ],
})
export class AppModule {}
