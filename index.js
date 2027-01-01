import { registerRootComponent } from 'expo';
import { registerNotificationActionTask } from './src/services/notificationActionTask';

import App from './App';

void registerNotificationActionTask().catch((error) => {
  console.warn('[push] background action registration failed:', error);
});

// registerRootComponent calls AppRegistry.registerComponent('main', () => App)
// and ensures the environment is set up correctly for Expo (dev build or Expo Go).
registerRootComponent(App);
