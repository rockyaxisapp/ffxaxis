const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('@expo/config-plugins');

const withNotificationDataImage = (config) =>
  withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const sourcePath = path.join(
        modConfig.modRequest.projectRoot,
        'node_modules',
        'expo-notifications',
        'android',
        'src',
        'main',
        'java',
        'expo',
        'modules',
        'notifications',
        'notifications',
        'model',
        'RemoteNotificationContent.kt',
      );
      let source = await fs.promises.readFile(sourcePath, 'utf8');
      const originalImageBlock = `  override suspend fun getImage(context: Context): Bitmap? {
    val uri = remoteMessage.notification?.imageUrl
    return uri?.let { downloadImage(it) }
  }

  override fun containsImage(): Boolean {
    return remoteMessage.notification?.imageUrl != null
  }`;
      const dataImageBlock = `  private val imageUri: Uri?
    get() = remoteMessage.notification?.imageUrl
      ?: remoteMessage.data["imageUrl"]?.let { Uri.parse(it) }

  override suspend fun getImage(context: Context): Bitmap? {
    return imageUri?.let { downloadImage(it) }
  }

  override fun containsImage(): Boolean {
    return imageUri != null
  }`;

      if (source.includes(originalImageBlock)) {
        source = source.replace(
          'import android.graphics.Bitmap\n',
          'import android.graphics.Bitmap\nimport android.net.Uri\n',
        );
        source = source.replace(originalImageBlock, dataImageBlock);
      } else if (!source.includes(dataImageBlock)) {
        throw new Error(
          'Notification image config plugin could not find the expected Expo Notifications source.',
        );
      }

      await fs.promises.writeFile(sourcePath, source, 'utf8');
      return modConfig;
    },
  ]);

module.exports = withNotificationDataImage;
