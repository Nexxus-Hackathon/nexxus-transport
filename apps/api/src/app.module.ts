import { Module } from "@nestjs/common";
import { DevController, HealthController, ItemsController } from "./controllers";
import { ITEMS_STORE, createItemsStore } from "./items.store";

@Module({
  controllers: [HealthController, ItemsController, DevController],
  providers: [{ provide: ITEMS_STORE, useFactory: () => createItemsStore() }],
})
export class AppModule {}
