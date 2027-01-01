const {
  withAndroidManifest,
  withMainActivity,
} = require('@expo/config-plugins');

const ACTIVITY_NOTIFICATION_INTENT = `
  override fun onNewIntent(intent: android.content.Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    if (intent.getBooleanExtra("ffx_call_open", false)) {
      expo.modules.callcontinuity.CallContinuityModule.notifyCallNotificationAction("open")
    }
  }
`;

const ACTIVITY_PIP = `
  override fun onUserLeaveHint() {
    super.onUserLeaveHint()
    if (expo.modules.callcontinuity.CallContinuityModule.shouldEnterPictureInPicture(this)) {
      if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
        val params = android.app.PictureInPictureParams.Builder()
          .setAspectRatio(android.util.Rational(9, 16))
          .build()
        setPictureInPictureParams(params)
        enterPictureInPictureMode(params)
      }
    }
  }

  override fun onPictureInPictureModeChanged(
    isInPictureInPictureMode: Boolean,
    newConfig: android.content.res.Configuration
  ) {
    super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
    expo.modules.callcontinuity.CallContinuityModule
      .notifyPictureInPictureModeChanged(isInPictureInPictureMode)
  }
`;

const withCallContinuity = (config) => {
  config = withAndroidManifest(config, (modConfig) => {
    const activity = modConfig.modResults.manifest.application?.[0]?.activity?.find(
      (item) => item.$?.['android:name'] === '.MainActivity',
    );
    if (!activity) {
      throw new Error('Call continuity plugin could not find the MainActivity manifest entry.');
    }
    activity.$['android:supportsPictureInPicture'] = 'true';
    activity.$['android:resizeableActivity'] = 'true';
    return modConfig;
  });

  return withMainActivity(config, (modConfig) => {
    let source = modConfig.modResults.contents;
    const insertionPoint = '  override fun getMainComponentName(): String';
    if (!source.includes(insertionPoint)) {
      throw new Error('Call continuity plugin could not find the MainActivity insertion point.');
    }
    if (!source.includes('ffx_call_open')) {
      source = source.replace(insertionPoint, `${ACTIVITY_NOTIFICATION_INTENT}\n${insertionPoint}`);
    }
    if (!source.includes('CallContinuityModule.shouldEnterPictureInPicture')) {
      source = source.replace(insertionPoint, `${ACTIVITY_PIP}\n${insertionPoint}`);
    }
    modConfig.modResults.contents = source;
    return modConfig;
  });
};

module.exports = withCallContinuity;
