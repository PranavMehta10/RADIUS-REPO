const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = 'radius-cmake-object-path-max';

/**
 * Keep CMake/Ninja object paths below the Windows 260-character MAX_PATH limit.
 *
 * AGP sets CMAKE_OBJECT_PATH_MAX=1024 for the app's autolinked CMake project.
 * Autolinked codegen sources from node_modules then produce object paths longer
 * than 260 characters, which Ninja rejects with:
 *   "Filename longer than 260 characters"
 *
 * 258 is high enough for CMake to shorten (hash) the longest React Native
 * codegen object names while keeping every generated object path at or below
 * 257 characters for this project layout. Lower values can stop CMake from
 * shortening names at all, which reintroduces the long paths.
 *
 * The setting is harmless on macOS/Linux, where long paths are supported and
 * CMake's default limit is 1000.
 */
module.exports = function withAndroidCmakeObjectPath(config) {
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') {
      throw new Error('withAndroidCmakeObjectPath requires a Groovy build.gradle');
    }

    let contents = config.modResults.contents;
    if (contents.includes(MARKER)) {
      return config;
    }

    const block = [
      '        externalNativeBuild {',
      '            cmake {',
      `                // ${MARKER}: keep Ninja object paths under Windows MAX_PATH (260).`,
      '                arguments.add("-DCMAKE_OBJECT_PATH_MAX=258")',
      '            }',
      '        }',
    ].join('\n');

    const defaultConfig = /^(\s*)defaultConfig\s*\{/m;
    if (!defaultConfig.test(contents)) {
      throw new Error('Could not find defaultConfig in android/app/build.gradle');
    }

    contents = contents.replace(defaultConfig, (match) => `${match}\n${block}`);
    config.modResults.contents = contents;

    return config;
  });
};
