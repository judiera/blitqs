module.exports = (sequelize, DataTypes) => {
  const EmergencyInfo = sequelize.define('EmergencyInfo', {
    id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    title: {
      type: DataTypes.STRING(200),
      allowNull: false,
    },
    // Message content in 3 languages
    messageEn: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    messageFr: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    messageMg: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    // Alert color in r,g,b,a format (e.g., "255,0,0,1" for red)
    color: {
      type: DataTypes.STRING(50),
      allowNull: false,
      defaultValue: '255,0,0,1', // Red by default
    },
    // Whether the alert is currently active
    enabled: {
      type: DataTypes.BOOLEAN,
      defaultValue: true,
    },
    // Optional time window for the alert
    startAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    endAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    // Priority/order of display
    priority: {
      type: DataTypes.INTEGER,
      defaultValue: 0,
    },
    // Blinking speed in milliseconds (0 for always visible)
    blinkingIntervalMs: {
      type: DataTypes.INTEGER,
      defaultValue: 500, // 500ms blink interval
    },
    createdAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
    updatedAt: {
      type: DataTypes.DATE,
      defaultValue: DataTypes.NOW,
    },
  }, {
    timestamps: true,
    tableName: 'EmergencyInfo',
  });

  return EmergencyInfo;
};
