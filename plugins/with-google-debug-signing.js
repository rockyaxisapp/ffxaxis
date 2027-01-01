const { withAppBuildGradle } = require('@expo/config-plugins');

const withGoogleDebugSigning = (config) =>
  withAppBuildGradle(config, (modConfig) => {
    let source = modConfig.modResults.contents;
    const keyDeclaration = 'def userDebugKeystore = new File(System.getProperty("user.home"), ".android/debug.keystore")';
    const signingLine = "storeFile userDebugKeystore.exists() ? userDebugKeystore : file('debug.keystore')";

    if (!source.includes(keyDeclaration)) {
      if (!source.includes('android {')) {
        throw new Error('Google debug signing plugin could not find the Android Gradle block.');
      }
      source = source.replace('android {', `${keyDeclaration}\n\nandroid {`);
    }

    if (!source.includes(signingLine)) {
      const localKeyLine = /storeFile\s+file\(['"]debug\.keystore['"]\)/;
      if (!localKeyLine.test(source)) {
        throw new Error('Google debug signing plugin could not find the debug keystore setting.');
      }
      source = source.replace(localKeyLine, signingLine);
    }

    modConfig.modResults.contents = source;
    return modConfig;
  });

module.exports = withGoogleDebugSigning;
