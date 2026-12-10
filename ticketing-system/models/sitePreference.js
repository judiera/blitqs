module.exports = (sequelize, DataTypes) => {
	// SitePreference stores arbitrary site-wide parameters as key -> value (string/JSON)
	const SitePreference = sequelize.define('SitePreference', {
		key: {
			type: DataTypes.STRING,
			primaryKey: true
		},
		value: {
			type: DataTypes.TEXT,
			allowNull: true
		}
	}, {
		tableName: 'SitePreferences',
		timestamps: false
	});

	return SitePreference;
};
