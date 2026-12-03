class Constants {
    static get DISCORD() {
        return {
            STATUS: {
                get ONLINE() {
                    return 'online';
                }
            },
            PERMS: {
                get USER_OVERRIDE() {
                    return 1;
                }
            },
            EMOJIS: {
                get CUSTOM() {
                    return {
                        get PBL0() {
                            return '<:pbl0:1273720212536954972>';
                        },
                        get PBL1() {
                            return '<:pbl1:1273720260633297029>';
                        },
                        get PBM0() {
                            return '<:pbm0:1273720276839829564>';
                        },
                        get PBM1() {
                            return '<:pbm1:1273720293822697624>';
                        },
                        get PBR0() {
                            return '<:pbr0:1273720327335313418>';
                        },
                        get PBR1() {
                            return '<:pbr1:1273720346809339976>';
                        }
                    }
                },
                get NUMBERS() {
                    return {
                        get 0() { return '0️⃣'; },
                        get 1() { return '1️⃣'; },
                        get 2() { return '2️⃣'; },
                        get 3() { return '3️⃣'; },
                        get 4() { return '4️⃣'; },
                        get 5() { return '5️⃣'; },
                        get 6() { return '6️⃣'; },
                        get 7() { return '7️⃣'; },
                        get 8() { return '8️⃣'; },
                        get 9() { return '9️⃣'; },
                        get TOP10() { return '🔟'; }
                    }
                },
                get COMMAND_APPLY() {
                    return '💌';
                },
                get COMMAND_SUPPORT() {
                    return '📞';
                },
                get COMMAND_APPLICATION() {
                    return '💌';
                },
                get COMBINELINE() {
                    return '｜';
                },
                get FIRSTPLACE() {
                    return '🥇';
                },
                get SECONDPLACE() {
                    return '🥈';
                },
                get THIRDPLACE() {
                    return '🥉';
                },
                get TROPHY() {
                    return '🏆';
                },
                get LOCK_CLOSED() {
                    return '🔒';
                },
                get KEY_LOCKED() {
                    return '🔐';
                },
                get FILE_CABINET() {
                    return '🗄️';
                },
                get GLOBE() {
                    return '🌐';
                },
                get CLOCK() {
                    return '🕒';
                },
                get YELLOW_CIRCLE() {
                    return '🟡';
                },
                get WHITE_CIRCLE() {
                    return '⚪';
                },
                get RED_CIRCLE() {
                    return '🔴';
                }
            },
            get LIMITS() {
                return {
                    get EMBED_DESCRIPTION() {
                        return 4096;
                    }
                }
            },
            get EPOCH_OFFSET() {
                return 1420070400000; // (01-01-2015) for Discord
            },
            get SNOWFLAKE_DIVIDER() { // part of: const timestamp = (id / Constants.DISCORD.SNOWFLAKE_DIVIDER) + Constants.DISCORD.EPOCH_OFFSET;
                return 4194304;
            },
            get EMBED_IMAGE_NAME() { // Used for simple Attachment image naming and retrieving
                return {
                    get BUILDER() {
                        return {
                            get DEFAULT_PNG_01() {
                                return 'default_01.png';
                            },
                        }
                    },
                    get EMBED() {
                        return {
                            get DEFAULT_PNG_01() {
                                return 'attachment://default_01.png';
                            }
                        }
                    }
                }
            }
        }
    }

    static get DC_ENUMS() {
        return {
            get TIMESTAMP() { // styles for DC.timestamp(), Discord renders them in the reader's timezone and language
                return {
                    get SHORT_TIME() { // 16:20
                        return 't';
                    },
                    get LONG_TIME() { // 16:20:30
                        return 'T';
                    },
                    get SHORT_DATE() { // 20/04/2021
                        return 'd';
                    },
                    get LONG_DATE() { // 20 April 2021
                        return 'D';
                    },
                    get SHORT_DATE_TIME() { // 20 April 2021 16:20
                        return 'f';
                    },
                    get FULL() { // Tuesday, 20 April 2021 16:20
                        return 'F';
                    },
                    get RELATIVE() { // in 2 hours / 2 months ago, updates live
                        return 'R';
                    }
                }
            },
            get VOICE() {
                return {
                    get CHANNEL_JOIN() {
                        return 'voiceJoin';
                    },
                    get CHANNEL_LEAVE() {
                        return 'voiceLeave';
                    },
                    get CHANNEL_SWITCH() {
                        return 'voiceChannelSwitch';
                    },
                    get CHANNEL_UNCHANGED() {
                        return 'voiceStateUnchanged';
                    },
                    get MUTE_ON() {
                        return 'voiceUserMuteOn';
                    },
                    get MUTE_OFF() {
                        return 'voiceUserMuteOff';
                    },
                    get DEAF_ON() {
                        return 'voiceUserDeafOn';
                    },
                    get DEAF_OFF() {
                        return 'voiceUserDeafOff';
                    },
                    get STREAM_ON() {
                        return 'voiceUserStreamOn';
                    },
                    get STREAM_OFF() {
                        return 'voiceUserStreamOff';
                    },
                }
            },
        }
    }

    static get NODE() {
        return {
            get PLATFROM() {
                return {
                    get WINDOWS() {
                        return 'win32';
                    },
                    get LINUX() {
                        return 'linux';
                    }
                }
            },
            get ENV() {
                return {
                    get PRODUCTION() {
                        return 'server.env';
                    },
                    get DEVELOPMENT() {
                        return '.env';
                    }
                }
            },
            get DC_CLIENT() {
                return {
                    get EVENTS() {
                        return {
                            get UNLIMITED_LISTENERS() {
                                return 0;
                            }
                        }
                    }
                }
            }
        }
    }

    static get CONSOLE() {
        return {
            get GOOD() {
                return '#1';
            },
            get WORKING() {
                return '#2';
            },
            get ERROR() {
                return '#3';
            },
            get LOADING() {
                return '#4';
            },
            get INFO() {
                return '#5';
            },
            get FOUND() {
                return '#6';
            }
        }
    }

    static get SYMBOLS() {
        return {
            get PERCENTAGE() {
                return '%';
            },
            get UNKOWN_01() {
                return '---';

            },
            get UNKOWN_02() {
                return '??';
            }
        }
    }

    static get IMAGES() {
        return {
            get CHART_BACKGROUND() {
                return 'chart-bg.png';
            }
        }
    }

    static get SEEDS() {
        return {
            get GITCHART() {
                return 32188084552374576; // Seed for user colors
            }
        }
    }

    static get GIT() {
        return {
            get GITHUB_SCOPES() {
                return 'user:read read:org';
            },
            get START_DAYS_BACK_FROM_TODAY() { // Git rank graph total days
                return 30;
            },
            get GRAPH() {
                return {
                    get SIZEX() {
                        return 1000;
                    },
                    get SIZEY() {
                        return 600;
                    },
                    get SCHEDULE() {
                        return '0 16 * * *';
                    },
                    get TARGET_X_SIZE() {
                        return 30;
                    }
                };
            },
            get PIECHART() {
                return {
                    get SIZEX() {
                        return 1000;
                    },
                    get SIZEY() {
                        return 1000;
                    }
                };
            },
            get API() {
                return {
                    get URL() {
                        return 'https://api.github.com';
                    },
                    get VERSION() {
                        return '2022-11-28';
                    },
                    get USER_AGENT() {
                        return 'code0-discord-bot';
                    },
                    get REQUEST_TIMEOUT_MS() {
                        return 20_000;
                    },
                    get PARALLEL_REQUESTS() {
                        return 5;
                    },
                    get SEARCH_MAX_PAGES() { // the search API stops at 1000 results (10 pages of 100)
                        return 10;
                    },
                    get SECONDARY_LIMIT_WAIT_SECONDS() { // GitHub asks to wait at least a minute when no retry-after is sent
                        return 60;
                    }
                }
            },
            get STATUS() { // GitHub status message (src/dc-guild/github-status.js)
                return {
                    get MESSAGE_ENTRY() { // TempEntryDB identifier for the posted message
                        return 'githubStatusMessage';
                    },
                    get MESSAGE_ENTRY_VALID_DAYS() {
                        return 365;
                    },
                    get ACTIVE_RUN_STATES() {
                        return ['queued', 'in_progress', 'waiting', 'pending', 'requested'];
                    },
                    get FAILED_RUN_CONCLUSIONS() {
                        return ['failure', 'timed_out', 'startup_failure'];
                    },
                    get REFRESH_BUTTON() {
                        return {
                            get ID() { // handled by src/commands/_github-status.js
                                return 'github-status-refresh';
                            },
                            get LABEL() {
                                return 'Refresh';
                            },
                            get EMOJI() {
                                return '🔄';
                            }
                        }
                    }
                }
            },
            get URL() {
                return {
                    OAUTH_LINK(state, scope) {
                        return `https://github.com/login/oauth/authorize?client_id=${process.env.GITHUB_CLIENT_ID}&state=${state}&scope=${encodeURIComponent(scope)}`;
                    },
                    get GRAPHQL() {
                        return 'https://api.github.com/graphql';
                    },
                    get ACCESS_TOKEN() {
                        return 'https://github.com/login/oauth/access_token';
                    }
                }
            }
        }
    }

    static get LANGUAGE_SYSTEM() {
        return {
            get HANDLER_TYPES() {
                return {
                    get INTERACTION() {
                        return 'interaction';
                    },
                    get COMMAND() {
                        return 'command';
                    },
                    get BUTTON() {
                        return 'button';
                    },
                    get AUTOCOMPLETE() {
                        return 'autocomplete';
                    },
                    get SELECTMENU() {
                        return 'selectmenu';
                    },
                    get AUTOMATIC() {
                        return 'automatic';
                    }
                }
            },
            get DEFAULTS() {
                return {
                    get LOCAL() {
                        return 'en';
                    },
                    get JSON_DATA_MAIN_KEY() {
                        return 'interaction';
                    }
                }
            },
            get VALID_EMBED_KEYS() {
                return new Set([
                    'title',
                    'description',
                    'url',
                    'timestamp',
                    'color',
                    'footer',
                    'image',
                    'thumbnail',
                    'author',
                    'fields'
                ]);
            },
            get DATA_TYPES() {
                return {
                    get TYPE_KEY() {
                        return '__type__';
                    },
                    get VARIABLES_KEY() {
                        return '__variables__';
                    },
                    get DISCORD_EMBED() {
                        return 'discordEmbed';
                    },
                    get STRING() {
                        return 'string';
                    }
                }
            }
        }
    }

    static get SETTINGS() {
        return {
            get DATE() {
                return {
                    get LOCALE() {
                        return {
                            get GERMAN() {
                                return 'de-DE';
                            },
                            get US() {
                                return 'en-US';
                            }
                        }
                    }
                }
            },
            get ENCODING() {
                return {
                    get UTF8() {
                        return 'utf-8';
                    },
                    get ASCII() {
                        return 'ASCII';
                    },
                    get HEX() {
                        return 'hex';
                    }
                }
            },
            get PREREMINDER_EVENTS() {
                return {
                    get MAX_TIMER_WINDOW_DAYS() {
                        return 7;
                    },
                    get REBUILD_INTERVAL_HOURS() {
                        return 6;
                    }
                }
            },
            get VOICE_STATS() {
                return {
                    get UPDATE_INTERVAL() {
                        return 30000;
                    }
                }
            }
        }
    }

    static get TIME_MULTIPLIER_MS() {
        return {
            get SECONDS() {
                return 1000;
            },
            get MINUTE() {
                return 1000 * 60;
            },
            get DAY() {
                return 1000 * 60 * 60 * 24;
            },
            get MONTH() {
                return 1000 * 60 * 60 * 24 * 30;
            }
        }
    }

    static get MONGO() {
        return {
            get SORT() {
                return {
                    get ASC() {
                        return 1;
                    },
                    get DESC() {
                        return -1;
                    }
                }
            },
            get DEFINITIONS() {
                return {
                    get CHANNEL_TYPES() {
                        return {
                            get VOICE() {
                                return 'voiceChannel';
                            },
                            get TEXT() {
                                return 'textChannel';
                            },
                            get DM() {
                                return 'dmTextChannel';
                            }
                        }
                    }
                }
            },
            get TABLES() {
                return {
                    get TEMP() {
                        return {
                            get CHECK_TIME_MS() {
                                return Constants.TIME_MULTIPLIER_MS.MINUTE * 60;
                            }
                        }
                    }
                }
            }
        }
    }

    static get CRYPTO() {
        return {
            get ALGORITHM() {
                return 'aes-256-cbc';
            },
            get SALT() {
                return 'salt';
            },
            get KEYLEN() {
                return 32;
            }
        }
    }

    static get REGEX() {
        return {
            get MESSAGE_CHECKS() {
                return {
                    get REPEATED_CHARS() {
                        return /(.)\1{3,}/;
                    }
                }
            },
            get _SINGLE_STRING() {
                return {
                    get DEBUG() {
                        return {
                            get SESSION_LIMIT() {
                                return 'Remaining';
                            },
                            get LATENCY() {
                                return 'Heartbeat acknowledged';
                            }
                        }
                    }
                }
            },
            get GIT_WEBHOOK() {
                return {
                    get COMMITS_COUNT() {
                        return /\d+(?= new commit| new commits)/;
                    },
                    get REPO_INFORMATION() {
                        return /\[(.*?):(.*?)\]/;
                    }
                }
            },
            get DEBUG() {
                return {
                    get SESSION_LIMIT_INFORMATION() {
                        return /^\[WS => Manager\] Session Limit Information\s+Total: (\d+)\s+Remaining: (\d+)$/;
                    },
                    get API_LATENCY() {
                        return /latency of (\d+)ms/;
                    }
                }
            },
            get LOGS() {
                return {
                    get LOG_ORIGIN() {
                        return /^\[(.*?)::(.*?)\]/;
                    }
                }
            }
        }
    }
}

module.exports = Constants;